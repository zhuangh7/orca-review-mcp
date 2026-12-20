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
    """Keep stdio alive across SSH outages. Never replay a window launch."""
    import queue
    sid=origin()
    events=queue.Queue(256)
    def read_input():
        try:
            for line in sys.stdin.buffer:
                request=json.loads(line)
                if request.get('method')=='tools/call':
                    request['params'].setdefault('_meta',{})['orcaReviewOrigin']=sid
                events.put((None,request))
        finally:events.put((None,None))
    def read_socket(sock):
        try:
            with sock.makefile('rb') as stream:
                for line in stream:events.put((sock,json.loads(line)))
        except (OSError,ValueError):pass
        finally:events.put((sock,None))
    reader=threading.Thread(target=read_input,daemon=True);reader.start()
    pending={}
    init=ready=sock=None
    backoff=.25
    def send(v):
        sock.sendall((json.dumps(v)+'\n').encode())
    def emit(v):
        try:print(json.dumps(v),flush=True)
        except BrokenPipeError:os._exit(0)
    def drop():
        nonlocal sock
        if sock:
            with contextlib.suppress(OSError):sock.shutdown(socket.SHUT_RDWR)
            sock.close()
        sock=None
        for key,v in list(pending.items()):
            if v.get('method')=='tools/call' and v['params'].get('name') not in (
                'review_reply','review_read','review_search','review_history','review_list'):
                del pending[key]
                emit(dict(jsonrpc='2.0',id=key,error=dict(code=-32000,message='Disconnected. Check window before retrying.')))
    while True:
        try:
            if sock is None and init:
                sock=socket.socket(socket.AF_UNIX)
                sock.connect(ADDR)
                send(dict(cwd=os.getcwd()))
                threading.Thread(target=read_socket,args=(sock,),daemon=True).start()
                send(init)
                if ready:send(ready)
                for req in pending.values():
                    if req is not init:send(req)
            src,v=events.get()
            if src is not None:
                if src is not sock:continue
                if v is None:
                    drop()
                    continue
                backoff=.25
                if 'method' not in v and 'id' in v:
                    if pending.pop(v['id'],None) is None:continue
                emit(v)
                continue
            if v is None:return
            method=v.get('method')
            if method=='initialize':init=v
            if method=='notifications/initialized':ready=v
            if method=='notifications/cancelled':pending.pop(v['params'].get('requestId'),None)
            if method and 'id' in v:pending[v['id']]=v
            if sock:send(v)
        except OSError:
            drop()
            if not reader.is_alive():return
            time.sleep(backoff)
            backoff=min(4,backoff*2)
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
