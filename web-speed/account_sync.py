"""Versioned workspace with per-account files. Source editor backups are never overwritten."""
import base64
import collections
import hashlib
import json
import math
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import threading
import time

PREFIX='/api/trial/sync/'
MIB=1024*1024
ID=re.compile('[0-9a-f]{64}')
LOCK=threading.RLock()

def encoded(obj):
    return json.dumps(obj,ensure_ascii=False,allow_nan=False,separators=(',',':')).encode()

def atomic(path,raw):
    tmp=path.with_suffix('.'+secrets.token_hex(12)+'.new')
    try:
        with tmp.open('xb') as out:
            out.write(raw)
            out.flush()
            os.fsync(out.fileno())
        tmp.replace(path)
    finally:tmp.unlink(missing_ok=True)

def checked_name(file):
    name=file.get('name')
    return name[:256] if isinstance(name,str) else ''

def file_meta(folder,file,video=False):
    data=file['data']
    raw=base64.b64decode(data.split(',',1)[1],validate=True)
    return store_media(folder,file,raw,video)

def store_media(folder,file,raw,video,require_video=False):
    key=hashlib.sha256(raw).hexdigest()
    path=folder/key
    created=not path.exists()
    if created:
        if shutil.disk_usage(folder).free<len(raw)+512*MIB or sum(p.stat().st_size for p in folder.iterdir())+len(raw)>2048*MIB:
            raise ValueError('空间不足')
        atomic(path,raw)
    mime=file.get('type','')
    if not re.fullmatch(r'(image|audio|video)/[a-zA-Z0-9.+_-]{1,48}',mime):mime='application/octet-stream'
    item={'cloudFile':key,'size':len(raw),'type':mime,'name':checked_name(file)}
    if video:
        try:
            info=json.loads(subprocess.check_output(['ffprobe','-loglevel','error','-protocol_whitelist','file',
                '-f','mov' if raw[4:8]==b'ftyp' else 'matroska','-select_streams','v:0','-show_entries',
                'stream=width,height:format=duration','-of','json',str(path)],stderr=subprocess.DEVNULL,timeout=4))
            stream=info['streams'][0]
            duration=float(info['format']['duration'])
            if math.isfinite(duration) and duration>0 and stream['width']>0 and stream['height']>0:
                item['spec']=[duration,stream['width'],stream['height']]
        except (subprocess.SubprocessError,IndexError,ValueError,KeyError,OSError):pass
    if require_video and ('spec' not in item or item['spec'][0]<1):
        # Only discard a newly written, unreferenced file while holding LOCK.
        if created:path.unlink(missing_ok=True)
        raise ValueError('视频至少需要 1 秒' if 'spec' in item else '无法识别视频，请使用 MP4 或 WebM')
    return item

class Workspace:
    def __init__(self,root,uid,db,retired=()):
        if not re.fullmatch('[a-f0-9]{32}',uid):raise ValueError('账号无效')
        self.uid=uid
        self.root=Path(root)/'account-sync'/uid
        self.files=self.root/'files'
        self.path=self.root/'current.json'
        self.db=db
        self.retired=set(retired)
        self.recent=collections.deque()
        with LOCK:
            self.files.mkdir(parents=True,exist_ok=True,mode=0o700)
            if not self.path.exists():self.seed()

    def seed(self):
        version,raw=self.db.editor_bytes(self.uid)
        source=json.loads(raw)
        if source:
            if source.get('ownerId')!=self.uid or source.get('schema')!='editor-v1':raise ValueError('账号备份不匹配')
            for _,branch in source['state']['branches']:
                branch['worklist']=[w for w in branch['worklist'] if w.get('jobId') not in self.retired]
            for item in source['media']+source['tracks']:
                f=item.get('file')
                if f and f.get('$merchantBlob'):item['file']=file_meta(self.files,f,item.get('video'))
            source['state']['page']='home'
            self.validate(source)
        obj=dict(version=1 if source else 0,updated=int(time.time()),data=source)
        atomic(self.root/'initial.json',encoded(obj))
        atomic(self.path,encoded(obj))

    def validate(self,data):
        if data['schema']!='editor-v1' or data['ownerId']!=self.uid:raise ValueError()
        state=data['state']
        if state['mediaCount']!=len(data['media']) or state['trackCount']!=len(data['tracks']):raise ValueError()
        branches=dict(state['branches'])
        if state['activeStoreId'] not in branches or not isinstance(state['stores'],list):raise ValueError()
        for k,b in branches.items():
            if type(k)!=int or not isinstance(b['shop'],str):raise ValueError()
            for field in ('worklist','items','queues'):
                if not isinstance(b[field],list):raise ValueError()
            for work in b['worklist']:
                if type(work['d']['m'])!=int or not 0<=work['d']['m']<len(data['media']):raise ValueError()
        for i,item in enumerate(data['media']+data['tracks']):
            if i<len(data['media']):
                if item['branch'] not in branches:raise ValueError()
                if item['original']>=0:continue
            f=item['file']
            if not ID.fullmatch(f['cloudFile']) or (self.files/f['cloudFile']).stat().st_size!=f['size']:raise ValueError()
            if item.get('poster') and not re.match(r'^data:image/(?:jpeg|webp|png);base64,',item['poster']):raise ValueError()

    def load(self):
        return json.loads(self.path.read_bytes())

    def save(self,body):
        with LOCK:
            current=self.load()
            if type(body.get('version'))!=int or current['version']!=body['version']:return None
            self.validate(body['data'])
            updated=dict(version=current['version']+1,updated=int(time.time()))
            raw=encoded(dict(updated,data=body['data']))
            if len(raw)>16*MIB or shutil.disk_usage(self.files).free<512*MIB:raise ValueError()
            atomic(self.root/('previous-%02d.json'%(current['version']%10)),encoded(current))
            atomic(self.path,raw)
            return updated

    def send_file(self,h,key):
        p=self.files/key
        if not p.is_file():return h.json({'error':'素材不可用'},404)
        total=p.stat().st_size
        req=re.fullmatch(r'bytes=(\d+)-(\d*)',h.headers.get('Range',''))
        start=int(req[1]) if req else 0
        end=min(total-1,int(req[2])) if req and req[2] else total-1
        if start>end:return h.json({'error':'请求范围错误'},416)
        h.send_response(206 if req else 200)
        if req:h.send_header('Content-Range',f'bytes {start}-{end}/{total}')
        h.send_header('Content-Type','application/octet-stream')
        h.send_header('Content-Disposition','attachment')
        h.send_header('Accept-Ranges','bytes')
        h.send_header('Cache-Control','private, no-store')
        h.send_header('Content-Length',str(end-start+1))
        h.end_headers()
        with p.open('rb') as reader:
            reader.seek(start)
            left=end-start+1
            while left:
                part=reader.read(min(left,65536))
                if not part:break
                try:h.wfile.write(part)
                except (ConnectionError,BrokenPipeError):break
                left-=len(part)

    def serve(self,h,path,post):
        action=path[len(PREFIX):]
        if not post and action.startswith('file/'+self.uid+'/') and ID.fullmatch(action.split('/')[-1]):
            return self.send_file(h,action.split('/')[-1])
        if h.headers.get('X-Trial-User')!=self.uid:return h.json({'error':'请刷新页面核对账号'},403)
        if not post and action=='meta':
            obj=self.load()
            return h.json(dict(version=obj['version'],updated=obj['updated'],size=self.path.stat().st_size if obj['data'] else 0))
        if not post and action=='state':
            return h.send_page(self.path.read_bytes(),'application/json; charset=utf-8')
        if post and action=='video':
            length=int(h.headers.get('Content-Length','0'))
            if not 0<length<=128*MIB:
                return h.json({'error':'请选择 128 MB 以内的视频'},413)
            mime=h.headers.get('X-Video-Type','')
            if h.headers.get_content_type()!='application/octet-stream' or not re.fullmatch(r'video/[a-zA-Z0-9.+_-]{1,48}',mime):
                return h.json({'error':'视频格式不正确'},415)
            if not h.server.bulk.acquire(timeout=8):
                return h.json({'error':'服务器忙，请稍后重试'},503)
            try:
                raw=h.rfile.read(length)
                if len(raw)!=length:return h.json({'error':'视频未传输完整'},400)
                with LOCK:
                    try:
                        info=store_media(self.files,{'type':mime},raw,True,require_video=True)
                    except ValueError as error:
                        return h.json({'error':str(error)},422)
                return h.json(info)
            finally:
                h.server.bulk.release()
        if post and action=='upload':
            body=h.json_body(176*MIB)
            if not isinstance(body.get('data'),str) or not body['data'].startswith('data:'):raise ValueError()
            with LOCK:
                info=file_meta(self.files,body,body.get('video'))
            return h.json(info)
        if post and action=='state':
            result=self.save(h.json_body(16*MIB))
            if result is None:return h.json({'error':'其他设备已更新，未覆盖账号数据。'},409)
            return h.json(result)
        return h.json({'error':'接口不存在'},404)
