"""Reuse one Codex stdio process. Isolate and release each individual request."""
import json
import queue
import re
import subprocess
import tempfile
import threading
import time


def reply_preview(raw):
    # Never display the remaining JSON while a structured reply is streaming.
    match=re.match(r'^\s*\{\s*"reply"\s*:\s*"((?:[^"\\]|\\.)*)',raw)
    if not match:return ''
    try:return json.loads('"'+match[1]+'"')[:1200]
    except ValueError:return ''


def read_events(stdout,events):
    try:
        for line in stdout:
            events.put(json.loads(line))
    except (OSError,ValueError):
        pass
    finally:
        events.put(None)


class ChatWorker:
    def __init__(self,executable,env,*,options=()):
        self.options=options
        self.exe=executable
        self.env=env
        self.lock=threading.Lock()
        self.proc=None
        self.folder=None
        self.seq=0

    def close(self):
        proc,self.proc=self.proc,None
        if proc:
            if proc.poll() is None:proc.terminate()
            try:proc.wait(timeout=3)
            except subprocess.TimeoutExpired:proc.kill()
            proc.stdin.close()
            proc.stdout.close()
        if self.folder:
            self.folder.cleanup()
            self.folder=None

    def send(self,method,params,identifier=None):
        data=dict(method=method,params=params)
        if identifier is not None:data['id']=identifier
        self.proc.stdin.write((json.dumps(data,ensure_ascii=False)+'\n').encode('utf8'))
        self.proc.stdin.flush()

    def read(self):
        try:x=self.events.get(timeout=max(0,self.deadline-time.monotonic()))
        except queue.Empty:raise RuntimeError('模型响应超时，请重试。') from None
        if x is None or 'error' in x or ('method' in x and 'id' in x):
            raise RuntimeError('对话服务连接中断，请重试。')
        return x

    def rpc(self,method,params):
        self.seq+=1
        self.send(method,params,self.seq)
        while True:
            msg=self.read()
            if msg.get('id')==self.seq:return msg['result']

    def start(self):
        if self.proc and self.proc.poll() is None:return
        self.close()
        self.folder=tempfile.TemporaryDirectory(prefix='merchant-worker-',ignore_cleanup_errors=True)
        self.proc=subprocess.Popen([self.exe,'app-server','--stdio',*self.options],stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,env=self.env,cwd=self.folder.name,
            creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        self.events=queue.Queue()
        threading.Thread(target=read_events,args=(self.proc.stdout,self.events),daemon=True).start()
        self.rpc('initialize',dict(clientInfo=dict(name='merchant-local',title='Merchant local',version='1.0'),
                                   capabilities={'experimentalApi':True}))
        self.send('initialized',{})

    def warm(self):
        with self.lock:
            self.deadline=time.monotonic()+12
            try:self.start()
            except Exception:self.close()

    def ask(self,model,rules,schema,parts,preview):
        with self.lock:
            self.deadline=time.monotonic()+100
            try:
                self.start()
                opts=dict(ephemeral=True,isolatedDynamicTools=True,dynamicTools=[],approvalPolicy='never',
                          sandbox='read-only',model=model,baseInstructions=rules,cwd=self.folder.name,
                          environments=[],developerInstructions='仅返回约定 JSON，先写 reply。')
                tid=self.rpc('thread/start',opts)['thread']['id']
            except Exception:
                # Older CLIs can still run exec. Never retry a turn after sending it.
                self.close()
                return None
            try:
                self.rpc('turn/start',dict(threadId=tid,input=parts,effort='low',outputSchema=schema))
                partial=last=answer=''
                while True:
                    msg=self.read()
                    p=msg.get('params',{})
                    if p.get('threadId')!=tid:continue
                    method=msg.get('method')
                    if method=='item/agentMessage/delta':
                        partial+=p['delta']
                        current=reply_preview(partial)
                        if current and current!=last:
                            preview(current)
                            last=current
                    if method=='item/completed' and p['item']['type']=='agentMessage':
                        answer=p['item']['text']
                    if method=='turn/completed':
                        if p['turn']['status']!='completed' or not answer:
                            raise RuntimeError('模型未返回完整回复，请核对网络与账号额度。')
                        break
                self.send('thread/unsubscribe',dict(threadId=tid),self.seq+1)
                self.seq+=1
                return json.loads(answer)
            except (BrokenPipeError,ConnectionResetError):
                self.close()
                raise
            except Exception:
                self.close()
                raise RuntimeError('未收到完整回复，请检查网络和登录状态后重试。') from None
