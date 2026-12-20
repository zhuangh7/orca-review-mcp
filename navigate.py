"""Read-only tracked source navigation. One worktree per stdio connection."""
import queue,sys,os,json,subprocess,re,stat
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
sys.path.insert(0,str(Path(__file__).resolve().parent/'syntax'))
def git(*args):
    p=subprocess.run(['git','--no-pager','-c','core.fsmonitor=false',*args],capture_output=True,timeout=30)
    if p.returncode not in (0,1):raise ValueError('Git unavailable')
    return p.stdout.decode('utf-8','replace').rstrip('\0').split('\0')
def source(f):
    if f not in paths or any(p in ('..','.git') for p in Path(f).parts):raise ValueError('Not in repository')
    path=Path(f)
    if path.resolve()!=Path.cwd()/path or not stat.S_ISREG(path.lstat().st_mode):raise ValueError('No symlinks')
    with path.open('rb') as stream:b=stream.read(3000001)
    if len(b)>3000000:raise ValueError('File exceeds 3 MB')
    if b'\0' in b:raise ValueError('Binary file')
    return b
def name(n):
    while n:
        if n.type in ('identifier','field_identifier','type_identifier','namespace_identifier'):return n
        n=n.child_by_field_name('declarator') or n.child_by_field_name('name') or n.child_by_field_name('field') or n.child_by_field_name('argument')
def analyze(f,symbol,focus,line):
    import tree_sitter as ts,tree_sitter_c,tree_sitter_cpp
    b=source(f)
    lang=tree_sitter_c if f.endswith('.c') else tree_sitter_cpp
    parser=ts.Parser(ts.Language(lang.language()))
    tree=parser.parse(b)
    out=[]
    lines=b.splitlines()
    def record(kind,node,owner=''):
        i=node.start_point.row
        out.append(dict(kind=kind,file=f,line=i+1,symbol=node.text.decode(errors='replace'),owner=owner,snippet=lines[i].decode(errors='replace').strip()[:165]))
    stack=[(tree.root_node,None)]
    while stack:
        node,fn=stack.pop()
        if node.type=='function_definition':
            fn=name(node.child_by_field_name('declarator'))
            if fn and fn.text==symbol:record('def',fn)
        elif node.type in ('type_definition','struct_specifier','union_specifier','enum_specifier','class_specifier','preproc_def','preproc_function_def','enumerator','field_declaration','declaration','parameter_declaration'):
            n=name(node)
            if n and n.text==symbol:
                body=node.child_by_field_name('body')
                decl=node.child_by_field_name('declarator')
                kind='decl' if (decl and decl.type=='function_declarator') or (not body and node.type.endswith('_specifier')) else 'def'
                record(kind,n,fn.text.decode(errors='replace') if fn else '')
        elif node.type=='call_expression':
            n=name(node.child_by_field_name('function'))
            if n:
                if n.text==symbol:record('in',n,fn.text.decode(errors='replace') if fn else '')
                if fn and fn.text==symbol:record('out',n,symbol.decode())
        stack.extend((x,fn) for x in reversed(node.named_children))
    return out
def handle(a):
    global paths,root
    if root is None:
        folder=Path(a['root']).resolve(strict=True)
        os.chdir(folder)
        if Path(git('rev-parse','--show-toplevel')[0].strip()).resolve()!=folder:raise ValueError('Not a worktree')
        root=folder
        paths=set(filter(None,git('ls-files','-z','--cached')))
    if a['op']=='list':return sorted(paths)
    if a['op']=='read':return source(a['file']).decode('utf-8','replace')
    symbol=a['symbol']
    if a['op']!='symbol' or not re.fullmatch('[a-zA-Z_][a-zA-Z_0-9]{0,159}',symbol):raise ValueError('Select an identifier')
    reason='未提供位置'
    if a.get('line') and 'column' in a and 'text' in a:
        try:
            from semantic import resolve
            return resolve(a,root,source,git)
        except (ImportError,OSError,RuntimeError,queue.Empty,subprocess.SubprocessError) as e:
            reason='clangd 不可用 · '+type(e).__name__
    hits=git('grep','--no-textconv','-I','-l','-z','-w','-F','-e',symbol,'--','*.c','*.h','*.cpp','*.cc','*.cu','*.cuh','*.hpp','*.cxx','*.xpu','*.inc')
    hits=[p for p in hits if p in paths]
    hits.sort(key=lambda p:(p!=a['file'],-len(os.path.commonpath([a['file'],p])),p))
    rows=[];skipped=0
    for f in hits[:80]:
        try:rows+=analyze(f,symbol.encode(),a['file'],a.get('line'))
        except (ValueError,OSError,IndexError):skipped+=1
    rows.sort(key=lambda x:('def','decl','out','in').index(x['kind']))
    return dict(engine="syntax",reason=reason,rows=rows[:500],partial=len(hits)>80 or len(rows)>500 or skipped>0,files=len(hits))
paths=set()
root=None
if __name__=='__main__':
    for raw in sys.stdin:
        try:print(json.dumps({'ok':True,'value':handle(json.loads(raw))}),flush=True)
        except Exception as exc:print(json.dumps({'error':str(exc)[:150]}),flush=True)
