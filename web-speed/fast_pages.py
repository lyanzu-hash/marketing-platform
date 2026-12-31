"""Split bundled demo assets once per service start. The original offline files stay intact."""
import base64
import gzip
import hashlib
import io
import json
import re
import subprocess
from functools import lru_cache
import tempfile
from pathlib import Path
from PIL import Image
if __package__:
    from . import workspace_page
else:
    import workspace_page

HERE = Path(__file__).resolve().parent
PREFIX = '/demo-assets/'
MIME = {'css':'text/css; charset=utf-8','webp':'image/webp','mp4':'video/mp4','mp3':'audio/mpeg','m4a':'audio/mp4','pcm':'application/octet-stream','png':'image/png'}
URL = re.compile(r'data:(image/webp|image/png|video/mp4|audio/mpeg);base64,([A-Za-z0-9+/=]+)')
ASSETS = {}
TEMP = None

PRIVATE_EDITS = [
    ('return {start,sync,card,panel,claim,clip,','return {filmRows,start,sync,card,panel,claim,clip,'),
    ("function library(){return title('我的作品',","function library(){const rows=generatedWorks.filmRows();return title('我的作品',"),
    ("+(!worklist.length?'<div class=\"empty\">","+(!rows.length?'<div class=\"empty\">"),
    ('worklist.map((v,i)=>v.jobId?', 'rows.map(({v,i})=>v.jobId?'),
    ("const queued=queues.some(q=>q.uid===v.d.uid);","const queued=!v.remote&&queues.some(q=>q.uid===v.d.uid);const source=v.remote||media[v.d.m];"),
    ("+thumb(v.d)+bar('<h3>'+nameOf(v.d)+'</h3>',","+(v.remote?'<img class=\"thumb\" alt=\"\" src=\"'+source.poster+'\">':thumb(v.d))+bar('<h3>'+nameOf(v.d)+'</h3>',"),
    ("media[v.d.m].el.videoWidth+' × '+media[v.d.m].el.videoHeight","source.el.videoWidth+' × '+source.el.videoHeight"),
    ("const clips=ownClips().filter(({m})=>(state.kind","const clips=generatedWorks.filmRows(true).filter(({m})=>(state.kind"),
    ("all=ownClips(),videos=all.filter","all=generatedWorks.filmRows(true),videos=all.filter"),
]
def validate_private(html):
    for old,new in PRIVATE_EDITS:
        if html.count(old)!=1:
            raise ValueError(old)

FILMS=(HERE/'films.js').read_bytes()
def private(body, films, retired=()):
    if not ASSETS or not films:
        return body
    meta=json.dumps(films).replace('<','\\u003c').encode()
    js=FILMS.replace(b'__FILMS__',meta)
    marker=b' async function scan(){'
    if body.count(marker)!=1:raise ValueError('Missing film insertion point')
    body=body.replace(marker,js+b'\n'+marker,1)
    if retired:
        marker=b'const pending=[],seen=new Set(),saved=new Set();'
        if body.count(marker)!=1:raise ValueError('Missing film history marker')
        saved=json.dumps(retired).replace('<','\\u003c').encode()
        body=body.replace(marker,b'const pending=[],seen=new Set(),saved=new Set('+saved+b');',1)
    for old,new in PRIVATE_EDITS:
        body=body.replace(old.encode(),new.encode(),1)
    return body

@lru_cache(maxsize=5)
def poster(path,mtime):
    return subprocess.check_output(['ffmpeg','-nostdin','-loglevel','error','-threads','1',
        '-ss','0.25','-i',str(path),'-frames:v','1','-vf','scale=320:-2',
        '-threads','1','-f','image2pipe','-vcodec','mjpeg','-q:v','5','-'],timeout=15)

def page(handler,body,mime):
    if (handler.path.partition('?')[0] in ('/', '/index.html', '/latest')
            and b'merchant-workspace" content=' in body):
        # The server already selected a default layout from the device headers.
        default = 'mobile' if '手机版'.encode() in body.partition(b'</title>')[0] else 'desktop'
        return False, workspace_page.layout_entry(default)
    body=private(body,getattr(handler,'account_films',None),getattr(handler,'retired_films',()))
    if b'merchant-workspace" content=' in body:
        body=workspace_page.apply(body.decode('utf-8')).encode('utf-8')
        if getattr(handler,'user',{}).get('shared'):
            body=body.replace(b'<script src="/trial.js"></script>',b'')
    if not re.search(r'(?:^|,)\s*gzip\s*(?:,|$)',handler.headers.get('Accept-Encoding','')):
        return False,body
    data=gzip.compress(body,compresslevel=5)
    handler.send_response(200)
    handler.send_header('Content-Type',mime)
    handler.send_header('Content-Length',str(len(data)))
    handler.send_header('Content-Encoding','gzip')
    handler.send_header('Vary','Accept-Encoding')
    handler.send_header('Cache-Control','no-store')
    handler.end_headers()
    handler.wfile.write(data)
    return True,None


def split(html, folder):
    def put(raw, ext):
        key = hashlib.sha256(raw).hexdigest() + '.' + ext
        path = folder/key
        if not path.exists():
            path.write_bytes(raw)
            if ext=='css':
                path.with_suffix('.css.gz').write_bytes(gzip.compress(raw,mtime=0))
        ASSETS[PREFIX+key] = (path,MIME[ext])
        return PREFIX+key

    def data_url(m):
        ext = {'image/webp':'webp','image/png':'png','video/mp4':'mp4','audio/mpeg':'mp3'}[m[1]]
        raw = base64.b64decode(m[2],validate=True)
        if ext == 'png' and m.string[m.start()-8:m.start()].endswith("artURL('"):
            # Only gallery illustrations get web-optimized copies, never user uploads.
            buf=io.BytesIO()
            with Image.open(io.BytesIO(raw)) as image:
                image.save(buf,'WEBP',quality=85,method=2)
            raw,ext=buf.getvalue(),'webp'
        return put(raw,ext)

    def change(source,target, count=1):
        nonlocal html
        if html.count(source)!=count:
            raise ValueError('页面构建标记不匹配 '+source[:55])
        html=html.replace(source,target)

    # Cache only the static base stylesheet, before user-specific injection.
    def stylesheet(match):
        css=match[1]
        if 'url(' in css or '@import' in css:
            return match[0]
        url=put(css.encode('utf8'),'css')
        return '<link rel="stylesheet" href="'+url+'">'
    html=re.sub(r'<style>([^<]{30000,})</style>',stylesheet,html,count=1)
    html=URL.sub(data_url,html)
    banks=re.search(r'const filmBank=(.+?),tuneBank=(.+?);\r?\n',html)
    def bank(b,ext):
        return json.dumps([[put(base64.b64decode(x,validate=True),ext) for x in row] for row in json.loads(b)])
    change(banks[0],'const filmBank='+bank(banks[1],'mp4')+',tuneBank='+bank(banks[2],'m4a')+';\n')
    host=re.search(r'const hostAssets=(.+?);\r?\n',html)
    hosts=json.loads(host[1])
    pcm=bytearray()
    for row in hosts[3]:
        audio=base64.b64decode(row[1],validate=True)
        row[1]=[len(pcm)//2,len(audio)//2]
        pcm.extend(audio)
    hosts.append(put(pcm,'pcm'))
    change(host[0],'const hostAssets='+json.dumps(hosts,ensure_ascii=False)+';\n')
    change("function artURL(src,mime='image/png'){","function artURL(src,mime='image/png'){if(src.startsWith('/demo-assets/'))return src;")
    change("url=URL.createObjectURL(new Blob([reelBytes(filmBank[s][i])],{type:'video/mp4'}));","url=filmBank[s][i];")
    change("function attachTune(d,s,j,duration){","async function attachTune(d,s,j,duration){")
    change("reelBytes(tuneBank[s][j])","await fetchDemo(tuneBank[s][j])")
    change("    function generate() {","    async function generate() {")
    change("if(q==='generate')generate();","if(q==='generate'&&!busyTune){busyTune=true;generate().catch(()=>toast('配乐加载失败，请重试')).finally(()=>busyTune=false)}")
    change("    async function generate() {","    let busyTune=false;\n    async function generate() {")
    change("attachTune(d,s,duration<=","await attachTune(d,s,duration<=")
    change("j<4)attachTune(d,s,j,duration);","j<4)await attachTune(d,s,j,duration);")
    change("if(form.music)attachTune(","if(form.music)await attachTune(")
    change("      nextId++;\n      finished=true;", "      if(branch!==activeStoreId||finished||d.uid!==nextId)return;\n      nextId++;\n      finished=true;")
    change("        const first=items.length;\n        for(const {d} of list)", "        if(!validPage())return;\n        const first=items.length;\n        for(const {d} of list)")
    change("const [hPhoto,hShapes,hMotion]=", (HERE/'lazy.js').read_text('utf8')+"\nconst [hPhoto,hShapes,hMotion]=")
    start=html.index('hostAssets.slice(0,3).map(')
    end=html.index(',hColors=',start)
    change(html[start:end],"hostAssets.slice(0,3).map(()=>new Image()),hTakes=hostAssets[3].map(([text,[offset,length]])=>({text,offset,pcm:{length}}))")
    change('function openSpeaker(){',"""async function openSpeaker(){
 const initial=getItem();
 try{await loadDemoVoice()}catch{return toast('示例配音加载失败，请重试')}
 if(initial!==getItem())return;
 loadDemoPortraits();""")
    change("const narration=defaultHost(item),file=hAudio(narration);","if(!voiceReady){loadDemoVoice().catch(()=>{});return null}const narration=defaultHost(item),file=hAudio(narration);")
    change("function hostFrame(c,d,t){","function hostFrame(c,d,t){loadDemoPortraits();")
    change("hPhoto.src","hostAssets[0]",2)
    change("clerkPortrait.src = clerkImage;","")
    change("if (digitalPeople.draw(context,x,y,width,height,true)||!clerkPortrait.naturalWidth) return;","if(!clerkPortrait.src)clerkPortrait.src=clerkImage; if (digitalPeople.draw(context,x,y,width,height,true)||!clerkPortrait.naturalWidth) return;")
    change(" await clerkPortrait.decode();","")
    change("pics=await Promise.all(sampleAssets.map(async src=>{const img=new Image();img.src=src;await img.decode();return img}));","pics=lazySamples();")
    change("function render(reset=true){","function render(reset=true){if(page==='queue'&&sector<4)loadDemoVoice().catch(()=>{});")
    return html

def prepare(runtime):
    global TEMP
    if TEMP: return
    TEMP=tempfile.TemporaryDirectory(prefix='merchant-public-')
    folder=Path(TEMP.name)
    media = runtime.read_demo_media(runtime.LATEST_DEMO_DIR) if (runtime.LATEST_DEMO_DIR/'demo-media.js').is_file() else None
    for name in set(runtime.LATEST_DEMO_PAGES.values()):
        file=runtime.LATEST_DEMO_DIR/name
        if file.is_file():
            try:
                body=split(runtime.read_demo(file,media),folder)
                validate_private(body)
            except (ValueError,IndexError,AttributeError,TypeError) as exc:
                print("Demo format changed, serving original pages:",type(exc).__name__,flush=True)
                ASSETS.clear()
                return
            (folder/name).write_text(body,encoding='utf8')
    runtime.LATEST_DEMO_DIR=folder

def asset(handler,path):
    if path not in ASSETS:
        handler.send_error(404)
        return False
    file,mime=ASSETS[path]
    css=file.suffix=='.css'
    compressed=css and not handler.headers.get('Range') and re.search(r'(?:^|,)\s*gzip\s*(?:,|$)',handler.headers.get('Accept-Encoding',''))
    if compressed:file=file.with_suffix('.css.gz')
    size=file.stat().st_size
    start,end=0,size-1
    match=re.fullmatch(r'bytes=(\d+)-(\d*)',handler.headers.get('Range',''))
    if match:
        start=int(match[1])
        if match[2]:end=min(end,int(match[2]))
        if start>end:
            handler.send_response(416)
            handler.send_header('Content-Range',f'bytes */{size}')
            handler.end_headers()
            return False
    handler.send_response(206 if match else 200)
    if css:handler.send_header('Vary','Accept-Encoding')
    if compressed:handler.send_header('Content-Encoding','gzip')
    handler.send_header('Accept-Ranges','bytes')
    if match: handler.send_header('Content-Range',f'bytes {start}-{end}/{size}')
    handler.send_header('Content-Length',str(end-start+1))
    handler.send_header('Content-Type',mime)
    # Base Handler.end_headers adds "private, no-store" to every authenticated
    # response. Replace only that default for a resolved, content-hashed asset.
    send=handler.send_header
    policy='private, max-age=31536000, immutable'
    if not getattr(handler,'owner',None):
        send('Cache-Control',policy)
    def asset_header(name,value):
        if name.lower()=='cache-control' and value=='private, no-store':
            value=policy
        send(name,value)
    try:
        handler.send_header=asset_header
        handler.end_headers()
    finally:
        handler.send_header=send
    with file.open('rb') as stream:
        stream.seek(start)
        left=end-start+1
        while left:
            part=stream.read(min(left,65536))
            if not part:break
            handler.wfile.write(part)
            left-=len(part)
    return False
