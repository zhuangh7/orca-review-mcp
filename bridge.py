"""Orca Review stdio transport. The socket admits only this uid. No TCP listener."""
import os,sys,socket,threading,json,base64,time,fcntl,struct,secrets,contextlib
ROOT=os.path.dirname(os.path.realpath(__file__))
ADDR=os.path.join(ROOT,'review.sock')
os.umask(0o077)
def origin():
    sid=os.getenv('ORCA_AGENT_SESSION_ID')
    if sid:return sid
    parent='/proc/'+str(os.getppid())
    try:
        if os.stat(parent).st_uid==os.getuid() and open(parent+'/comm').read().strip() in ('codex','agy'):
            for item in open(parent+'/environ','rb').read().split(b'\0'):
                if item.startswith(b'ORCA_AGENT_SESSION_ID='):return item.split(b'=',1)[1].decode()
    except (OSError,UnicodeError):pass
    return ''
def proxy():
    sid=origin()
    s=socket.socket(socket.AF_UNIX)
    for i in range(35):
        try:
            s.connect(ADDR)
            break
        except OSError:
            if i==34:sys.exit('Orca Review Windows relay unavailable')
            time.sleep(.2)
    s.sendall((json.dumps(dict(cwd=os.getcwd()))+'\n').encode())
    def send():
        try:
            for l in sys.stdin.buffer:
                v=json.loads(l)
                if v.get('method')=='tools/call':
                    meta=v['params'].setdefault('_meta',{})
                    meta['orcaReviewOrigin']=sid
                    l=(json.dumps(v)+'\n').encode()
                s.sendall(l)
        finally:
            with contextlib.suppress(OSError):s.shutdown(socket.SHUT_WR)
    threading.Thread(target=send,daemon=True).start()
    try:
        while True:
            b=s.recv(65536)
            if not b:break
            sys.stdout.buffer.write(b);sys.stdout.buffer.flush()
    finally:s.close()
def serve():
    lock=open(os.path.join(ROOT,'relay.lock'),'a')
    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
    with contextlib.suppress(FileNotFoundError):os.unlink(ADDR)
    server=socket.socket(socket.AF_UNIX);server.bind(ADDR);server.listen(48)
    peers={};write=threading.Lock()
    def emit(i,event,data=''):
        with write:
            try:print(json.dumps([i,event,data],separators=(',',':')),flush=True)
            except BrokenPipeError:os._exit(0)
    def talk(s):
        i=secrets.token_hex(10)
        try:
            with s.makefile('rb') as f:
                cwd=json.loads(f.readline(8192))['cwd']
                peers[i]=s;emit(i,'open',cwd)
                for l in f:
                    if len(l)>2097152:break
                    emit(i,'data',base64.b64encode(l).decode())
        finally:
            peers.pop(i,None);s.close();emit(i,'end')
    def accept():
        while True:
            s,_=server.accept()
            uid=struct.unpack('3i',s.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))[1]
            if uid!=os.getuid() or len(peers)>=48:s.close();continue
            threading.Thread(target=talk,args=(s,),daemon=True).start()
    threading.Thread(target=accept,daemon=True).start()
    emit('','ready')
    try:
        for line in sys.stdin.buffer:
            i,op,data=json.loads(line)
            s=peers.get(i)
            if not s:continue
            with contextlib.suppress(OSError):
                if op=='end':s.shutdown(socket.SHUT_RDWR)
                else:s.sendall(base64.b64decode(data))
    finally:
        server.close()
        with contextlib.suppress(FileNotFoundError):os.unlink(ADDR)
if __name__=='__main__':
    if sys.argv[1:]==['--listen']:serve()
    else:proxy()
