"""Position-sensitive clangd client. Keep all state under the review installation."""
import atexit
import hashlib
import json
import os
from pathlib import Path
import queue
import re
import shutil
import subprocess
import threading
import time
from urllib.parse import unquote, urlsplit

HERE = Path(__file__).resolve().parent
STATE = HERE / 'semantic'


def database(root):
    path = STATE / hashlib.sha256(os.fsencode(root)).hexdigest()[:20]
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    return path


class Client:
    def __init__(self, root):
        self.root = root
        exe = os.environ.get('REVIEW_CLANGD') or shutil.which('clangd') or HERE / 'semantic/current/bin/clangd'
        directory = database(root)
        self.db = directory / 'compile_commands.json'
        for f in (root/'compile_commands.json',root/'build/compile_commands.json'):
            if f.is_file() and not f.is_symlink():
                if not self.db.exists() or self.db.stat().st_mtime < f.stat().st_mtime:
                    tmp = directory / ('db-%s.tmp' % os.getpid())
                    shutil.copyfile(f, tmp)
                    tmp.replace(self.db)
                break
        self.commands = set()
        if self.db.is_file():
            for row in json.loads(self.db.read_text()):
                self.commands.add((Path(row['directory']) / row['file']).resolve())
        args = [str(exe), '--compile-commands-dir='+str(directory), '--enable-config=0',
                '--background-index='+('1' if self.commands else '0'), '-j=2',
                '--clang-tidy=0', '--log=error', '--pch-storage=memory']
        env = dict(os.environ, XDG_CACHE_HOME=str(directory/'cache'), TMPDIR=str(directory))
        self.p = subprocess.Popen(args, cwd=root, env=env, stdin=subprocess.PIPE,
                                  stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        self.inbox = queue.Queue()
        self.seq = 0
        self.opened = {}
        self.errors = {}
        self.building = False
        threading.Thread(target=self.reader, daemon=True).start()
        atexit.register(self.close)
        init = self.ask('initialize', dict(processId=os.getpid(), rootUri=root.as_uri(),
            capabilities={'window':{'workDoneProgress':True},
                          'textDocument':{'callHierarchy':{}, 'hover':{'contentFormat':['plaintext']}}}))
        self.version = init.get('serverInfo',{}).get('version','').split(' (')[0][:45]
        self.send(method='initialized', params={})

    def reader(self):
        try:
            while True:
                headers = {}
                while True:
                    raw = self.p.stdout.readline()
                    if not raw:
                        return
                    if not raw.strip():
                        break
                    k,v = raw.decode().split(':',1)
                    headers[k.lower()] = v.strip()
                self.inbox.put(json.loads(self.p.stdout.read(int(headers['content-length']))))
        finally:
            self.inbox.put(None)

    def send(self, **payload):
        data = json.dumps(dict(jsonrpc='2.0', **payload)).encode()
        self.p.stdin.write(b'Content-Length: %d\r\n\r\n'%len(data)+data)
        self.p.stdin.flush()

    def ask(self, method, params, optional=False):
        self.seq += 1
        self.send(id=self.seq, method=method, params=params)
        deadline = time.monotonic()+18
        while True:
            obj = self.inbox.get(timeout=max(0,deadline-time.monotonic()))
            if obj is None:
                raise RuntimeError('clangd stopped')
            if 'method' in obj:
                v = obj.get('params',{})
                if 'id' in obj:
                    self.send(id=obj['id'],result=None)
                elif obj['method']=='textDocument/publishDiagnostics':
                    self.errors[v['uri']] = [d for d in v['diagnostics'] if d.get('severity')==1]
                elif obj['method']=='$/progress' and 'index' in str(v.get('token')).lower():
                    self.building = v['value'].get('kind')!='end'
            elif obj.get('id')==self.seq:
                if 'error' in obj and not optional:
                    raise RuntimeError(obj['error']['message'])
                return obj.get('result')

    def open(self, path, text):
        uri = path.as_uri()
        sig = hash(text)
        if self.opened.get(uri)==sig:
            return
        if uri in self.opened:
            self.send(method='textDocument/didClose',params={'textDocument':{'uri':uri}})
        self.opened[uri]=sig
        lang='c' if path.suffix in ('.c','.h') else 'cpp'
        self.send(method='textDocument/didOpen',params={'textDocument':dict(uri=uri,text=text,languageId=lang,version=self.seq)})

    def close(self):
        if self.p.poll() is None:
            self.p.terminate()
            try:
                self.p.wait(timeout=2)
            except subprocess.TimeoutExpired:
                self.p.kill()
                self.p.wait()


def utf_index(text, offset):
    return len(text.encode('utf-16-le')[:offset*2].decode('utf-16-le'))


def binding_candidates(symbol, git, source, commands, base):
    """Unbuilt units have no symbol identity. Do not mix these with LSP references."""
    import tree_sitter as ts, tree_sitter_c, tree_sitter_cpp
    paths = git('grep','-l','-z','-I','-E','-e',r'(\.|->)[[:blank:]]*'+symbol+r'[[:blank:]]*=[^=]',
                '--','*.c','*.cc','*.cpp','*.cxx','*.cu')
    for file in paths[:32]:
        if not file or Path(file).absolute() in commands:
            continue
        try:
            code=source(file)
        except (OSError,ValueError):
            continue
        grammar=tree_sitter_c if file.endswith('.c') else tree_sitter_cpp
        top=ts.Parser(ts.Language(grammar.language())).parse(code).root_node
        stack=[top]
        while stack:
            node=stack.pop()
            if node.type=='assignment_expression':
                left=node.child_by_field_name('left')
                field=left.child_by_field_name('field') if left else None
                right=node.child_by_field_name('right')
                if (field and field.text==symbol.encode() and right and
                    re.fullmatch(rb'&?\s*[A-Za-z_]\w*',right.text) and
                    (not base or re.search(rb'\b'+base.encode()+rb'\s*(?:\.|->)\s*'+symbol.encode()+rb'$',left.text))):
                    yield dict(file=file,line=field.start_point.row+1,kind='possible',
                               snippet=node.text.decode(errors='replace')[:165],
                               symbol=right.text.decode(errors='replace')[:80])
            stack.extend(node.named_children)


def lookup(client, a, source, git):
    f=a['file']
    word=a['symbol']
    text=source(f).decode('utf8')
    path=client.root/f
    uri=path.as_uri()
    lines=text.split('\n')
    index=a['line']-1
    offset=a['column']
    if index<0 or index>=len(lines) or not isinstance(offset,int) or offset<0:
        raise ValueError('位置不在当前工作树')
    line=lines[index].rstrip('\r')
    if line!=a['text'] or not line.startswith(word,utf_index(line,offset)):
        raise ValueError('内容已变化，请刷新审查')
    client.open(path,text)
    pos=dict(textDocument={'uri':uri},position=dict(line=index,character=offset))
    def req(method,**kwargs):
        return client.ask('textDocument/'+method,{**pos,**kwargs},True)
    defs=req('definition') or []
    info=(req('hover') or {}).get('contents',{})
    hover=info.get('value','') if isinstance(info,dict) else ''
    macro=hover.startswith('macro ') or '#define '+word in hover
    pointer=bool(re.search(r'\(\s*\*[^)]*\)\s*\(',hover)) and not macro and not hover.startswith('function ')
    decls=req('declaration') or []
    # A newly started server first loads shards from disk. Give it time to
    # replace declaration-only responses, without blocking on a full rebuild.
    if client.building and hover.startswith('function ') and defs==decls:
        for _ in range(8):
            time.sleep(.35)
            defs=req('definition') or []
            if not client.building or defs!=decls:
                break
    rows=[]
    seen=set()
    texts={f:lines}
    partial=False
    def location(loc):
        u=urlsplit(loc['uri'])
        if u.scheme!='file' or u.netloc:
            return
        p=Path(unquote(u.path))
        try:
            rel=str(p.relative_to(client.root))
            if rel not in texts:
                texts[rel]=source(rel).decode('utf8','replace').split('\n')
            start=loc['range']['start']
            ln=start['line']
            return rel,ln,texts[rel][ln].rstrip('\r'),start['character']
        except (OSError,ValueError,IndexError):
            return
    def add(loc,kind,label=word,owner=''):
        nonlocal partial
        pt=location(loc)
        if not pt:
            partial=True
            return
        file,n,s,col=pt
        key=(file,n,col,kind)
        if key not in seen:
            seen.add(key)
            rows.append(dict(kind=kind,file=file,line=n+1,column=col,symbol=label,
                             owner=owner,snippet=s.strip()[:160]))
    items=[] if pointer or macro else req('prepareCallHierarchy') or []
    # clangd toggles between declaration and definition when invoked on
    # either one. Normalize those locations for the two separate tabs.
    for item in items:
        if item.get('uri')!=uri or item.get('kind') not in (6,9,12):
            continue
        sel=item['selectionRange']
        if sel['start']!=pos['position']:
            continue
        end=item['range']['end']['line']
        head='\n'.join(lines[index:end+1])
        here=dict(uri=uri,range=sel)
        if '{' in head and not head.rstrip().endswith(';'):
            decls=[x for x in defs if x!=here]
            defs=[here]
        elif head.rstrip().endswith(';'):
            decls=[here]
            defs=[x for x in defs if x!=here]
    for loc in defs:
        pt=location(loc)
        only_decl=pt and hover.startswith('function ') and loc in decls and pt[2].rstrip().endswith(';')
        add(loc,'decl' if only_decl else 'def')
    for loc in decls:
        if loc not in defs:
            add(loc,'decl')
    if not macro and not pointer:
        for item in items[:4]:
            if item.get('kind') not in (6,9,12):
                continue
            for direction,side,kind in [('incomingCalls','from','in'),('outgoingCalls','to','out')]:
                calls=client.ask('callHierarchy/'+direction,dict(item=item),True)
                if calls is None:
                    partial=True
                for entry in calls or ():
                    other=entry[side]
                    if kind=='out' and not entry.get('fromRanges'):
                        add(dict(uri=other['uri'],range=other['selectionRange']),kind,other['name'])
                    for rng in entry.get('fromRanges',[]):
                        if kind=='in':
                            loc=dict(uri=other['uri'],range=rng)
                            hit=location(loc)
                            if hit:
                                src=hit[2]; j=utf_index(src,hit[3])
                                if re.search(r'(?<![=!<>])=(?!=)\s*&?\s*$',src[:j]) and not re.match(r'\s*\(',src[j+len(word):]):
                                    add(loc,'bind',word,other['name'])
                                    continue
                        add(dict(uri=(other if kind=='in' else item)['uri'],range=rng),
                            kind,other['name'],other['name'])
    refs=req('references',context={'includeDeclaration':False}) or []
    if len(refs)>600:
        partial=True
    for loc in refs[:600]:
        pt=location(loc)
        if not pt:
            partial=True
            continue
        file,n,s,col=pt
        i=utf_index(s,col)
        tail=s[i+len(word):]
        assignment=re.match(r'\s*=(?!=)\s*&?\s*([A-Za-z_]\w*)',tail)
        if pointer and assignment:
            add(loc,'bind',assignment[1])
        elif pointer and re.match(r'\s*\)?\s*\(',tail):
            add(loc,'indirect')
        else:
            add(loc,'ref')
    if pointer and hover.startswith('field '):
        try:
            m=re.search(r'(\w+)\s*(?:\.|->)\s*$',line[:utf_index(line,offset)])
            for row in binding_candidates(word,git,source,client.commands,m[1] if m else ''):
                if not any(x['file']==row['file'] and x['line']==row['line'] for x in rows):
                    rows.append(row)
        except (ImportError,subprocess.SubprocessError):
            partial=True
    errors=client.errors.get(uri,[])
    return dict(engine='clangd',version=client.version,rows=rows,
                partial=partial or client.building or bool(errors),indexing=client.building,
                diagnostics=len(errors),compiled=path in client.commands,hover=hover[:650],
                category='函数指针' if pointer else '宏' if macro else '符号',
                files=len(texts))


_instance=None
def resolve(a,root,source,git):
    global _instance
    if _instance is None or _instance.root!=root or _instance.p.poll() is not None:
        if _instance:
            _instance.close()
        _instance=Client(root)
    try:
        return lookup(_instance,a,source,git)
    except (queue.Empty,BrokenPipeError,RuntimeError):
        _instance.close()
        _instance=None
        raise
