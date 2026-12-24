"""Local-only preview of the two standalone pages, independent of the trial service."""
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit
from shutil import copyfileobj
import sys
import os
import json

WORK = Path(__file__).resolve().parent
VOICE = WORK / 'voice-clone-runtime'
RUNTIME = WORK.parent / '本地商家素材制作' / '商家营销助手'
sys.path[:0] = [str(RUNTIME), str(VOICE / 'lib')]
cached_models = VOICE / 'models'
os.environ.setdefault('MERCHANT_VOICE_MODELS', str(cached_models if cached_models.is_dir() else RUNTIME / 'voice-models'))
import voice_clone

def feature(path):
    if path=='/api/voice-clone':
        return voice_clone
    if path=='/api/speech-input':
        import speech_input
        return speech_input

ROOT = Path(__file__).resolve().parent.parent / 'outputs' / '商家营销助手_简版方案与原型'
HOST = '127.0.0.1'
PREVIEW = """<!DOCTYPE html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>商家营销助手 · DEVICE端预览</title>
<style>
body{margin:0;display:grid;place-items:center;height:100dvh;background:#e6eff9}
iframe{display:block;width:100%;height:100%;border:0;background:#fff}
@media(min-width:540px){body.phone iframe{width:390px;max-height:852px;box-shadow:0 12px 55px #143d7221;border-radius:20px}}
</style>
<body class="CLASSNAME">
<iframe title="商家营销助手" src="/app.html" allow="camera; microphone; fullscreen"></iframe>
<script>
const screenFrame=document.querySelector('iframe');
screenFrame.addEventListener('load',()=>{
  const w=screenFrame.contentWindow;
  let tries=0;
  function enter(){
    if(w.document.querySelector('.dialogue,dialog[open]')?.getClientRects().length)return;
    const portal=Array.from(w.document.querySelectorAll('body *')).find(el=>el.shadowRoot)?.shadowRoot;
    if(portal?.querySelector('#message')?.getClientRects().length)return;
    if(w.document.querySelector('.plan-sheet')?.getClientRects().length){
      const button=[...w.document.querySelectorAll('[data-route=home]'),...portal?.querySelectorAll('[data-route=home]')||[]].find(el=>el.getClientRects().length);
      if(button){button.click();return}
    }
    if(++tries<200)setTimeout(enter,100);
  }
  enter();
});
</script></body></html>"""


class Preview(BaseHTTPRequestHandler):
    def log_message(self,*args):
        pass

    def do_HEAD(self):
        self.serve(False)

    def do_GET(self):
        self.serve(True)

    def reply(self,value,code=200,body=True):
        wav=isinstance(value,bytes)
        payload=value if wav else json.dumps(value,ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('Content-Type','audio/wav' if wav else 'application/json; charset=utf-8')
        self.send_header('Content-Length',str(len(payload)))
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        if body:
            try:
                self.wfile.write(payload)
            except ConnectionError:
                pass

    def do_POST(self):
        host=f'{HOST}:{self.server.server_port}'
        if self.headers.get('Host')!=host or self.headers.get('Origin')!='http://'+host:
            return self.send_error(403)
        engine=feature(self.path)
        if engine is None or self.headers.get_content_type()!='application/json':
            return self.send_error(404)
        try:
            size=int(self.headers.get('Content-Length','0'))
            if not 0<size<=engine.MAX_BODY:
                return self.reply({'error':'录音过长，请缩短后重试。'},413)
            data=json.loads(self.rfile.read(size))
        except (ValueError,RecursionError):
            return self.reply({'error':'请重新选择样音。'},400)
        try:
            self.reply(engine.render(data))
        except ValueError as exc:
            self.reply({'error':str(exc)},503 if type(exc) is not ValueError else 400)

    def serve(self,body):
        if self.headers.get('Host') != f'{HOST}:{self.server.server_port}':
            return self.send_error(403)
        route=urlsplit(self.path).path
        engine=feature(route)
        if engine is not None:
            return self.reply(engine.capability(),body=body)
        device=self.server.device
        path=ROOT/f'{device}端_商家营销助手.html'
        if route not in ('/','/app.html'):
            return self.send_error(404)
        index=PREVIEW.replace('DEVICE',device).replace('CLASSNAME','phone' if device=='手机' else 'desktop').encode()
        self.send_response(200)
        self.send_header('Content-Type','text/html; charset=utf-8')
        self.send_header('Content-Length',str(len(index) if route=='/' else path.stat().st_size))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Frame-Options','SAMEORIGIN')
        self.end_headers()
        if not body:
            return
        if route=='/':
            self.wfile.write(index)
        else:
            with path.open('rb') as data:
                copyfileobj(data,self.wfile)


def running():
    from urllib.request import urlopen
    for port,device in ((8788,'PC'),(8789,'手机')):
        try:
            with urlopen(f'http://{HOST}:{port}/',timeout=2) as r:
                if f'商家营销助手 · {device}端预览'.encode() not in r.read(2048):
                    return False
        except (ValueError,OSError):
            return False
    return True


def main():
    launch='--open' in sys.argv
    if launch:
        import webbrowser
        if running():
            webbrowser.open(f'http://{HOST}:8788/')
            return
    # Different origins allow both windows to save independently.
    with ThreadingHTTPServer((HOST,8788),Preview) as pc, ThreadingHTTPServer((HOST,8789),Preview) as phone:
        pc.device='PC'
        phone.device='手机'
        Thread(target=phone.serve_forever,daemon=True).start()
        if launch:
            Thread(target=webbrowser.open,args=(f'http://{HOST}:8788/',),daemon=True).start()
        pc.serve_forever()


if __name__=='__main__':
    main()
