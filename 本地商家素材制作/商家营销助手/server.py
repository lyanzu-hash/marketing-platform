"""Local model-ready merchant marketing prototype. Run: python server.py."""
import base64, hashlib, io, json, os, re, sqlite3, subprocess, threading, time, uuid, zipfile
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing, nullcontext
from contextvars import copy_context
from copy import deepcopy
from html import escape
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
import runtime
import sys
import soundtrack
import video_series
from runtime import ROOT, activate, has_media_tools

activate()
from PIL import Image,ImageOps,ImageDraw,ImageFont
from model_bridge import Bridge,ModelError,VideoTerminalError,data_parts
from local_materials import local_plan, compose_photo
import cm_i2v
from local_video import validate_storyboard, render_storyboard
from phone_access import PhoneControl

HTML=ROOT/'AI商家营销_移动端交互Demo_V2.html'
DATA_ROOT=getattr(runtime,'TRIAL_DATA',ROOT)
STORE=DATA_ROOT/'generated';STORE.mkdir(exist_ok=True)
CONFIG=DATA_ROOT/'config.json'
if not CONFIG.exists():
    CONFIG = ROOT / 'config.example.json'
SETTINGS=json.loads(CONFIG.read_text('utf-8-sig'))
BRIDGE=Bridge(SETTINGS)
JOBS={};LOCK=threading.RLock();POOL=ThreadPoolExecutor(max_workers=3)
DB=DATA_ROOT/'workspace.sqlite3'


def compact_request(req):
    # A completed job only needs its metadata to list, export, edit or reuse it.
    # Never retain every historical base64 photo and video in process memory.
    return {k:req[k] for k in ('platform','request_id','formats','count','facts','duration','ratio','voice','prompt','client_store','input_hash','resolution','shot_title','camera_note','sound','project')
            if k in req}


def load_input(raw):
    request=json.loads(raw)
    for key in ('source_image','source_video'):
        if request.get(key+'s'):
            request[key]=request[key+'s'][0]
    return request


def checkpoint(job):
    # Store uploaded media once, so updating progress doesn't rewrite large videos.
    with LOCK, closing(sqlite3.connect(DB, timeout=30)) as db, db:
        key = job['id']
        if not db.execute('SELECT 1 FROM job_inputs WHERE id=?', (key,)).fetchone():
            request = job['request'].copy()
            for field in ('source_image', 'source_video'):
                if request.get(field + 's'):
                    request.pop(field, None)
            db.execute('INSERT INTO job_inputs VALUES (?,?)', (key, json.dumps(request, ensure_ascii=False)))
        state = {k: v for k, v in job.items() if k != 'request'}
        state['summary']=compact_request(job['request'])
        db.execute('INSERT OR REPLACE INTO jobs VALUES (?,?)', (key, json.dumps(state, ensure_ascii=False)))


def cm_can_resume(job):
    parts=job.get('request',{}).get('project',{}).get('parts',[])
    # If the last render failed locally, joining already downloaded parts is safe.
    done=job.get('completed_parts',0)
    # A committed part is safe to skip. Never resend a started part without a ticket.
    local_join=len(parts)>1 and done==len(parts)
    next_part=(len(parts)>1 and 0<done<len(parts) and job.get('started_part')==done-1)
    return bool(job.get('kind') in ('cm_clip','cm_i2v') and (job.get('cm_ticket') or local_join or next_part) and not job.get('cm_terminal')
                and job['status'] in ('cancelled','failed'))


def restore_jobs():
    interrupted = []
    with closing(sqlite3.connect(DB, timeout=30)) as db:
        db.execute('CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, payload TEXT NOT NULL)')
        db.execute('CREATE TABLE IF NOT EXISTS job_inputs (id TEXT PRIMARY KEY, data TEXT NOT NULL)')
        for jid, raw in db.execute('SELECT id, payload FROM jobs'):
            try:
                job = json.loads(raw)
                if 'summary' in job:
                    job['request']=job.pop('summary')
                elif 'request' not in job:
                    row=db.execute('SELECT data FROM job_inputs WHERE id=?',(jid,)).fetchone()
                    if not row:continue
                    job['request']=compact_request(load_input(row[0]))
                if job['status'] in ('queued','running','cancelling'):
                    if job.get('kind')=='cm_i2v' and job.get('cm_ticket') and not job.get('cancel_requested'):
                        job['polling_wait']=True
                    job.update(status='failed', error='上次服务中断，已完成素材保留；请重试未完成项', stage='等待恢复')
                    if job.get('kind') in ('cm_clip','cm_i2v'):
                        job['error']=('服务重启，可继续查询原任务。' if job.get('cm_ticket') else
                                      '服务重启，未取得任务号。请先核对平台记录，避免重复计费。')
                    if cm_can_resume(job) and not job.get('cm_ticket'):
                        job['error']='已保存完成片段。可继续制作剩余部分，已完成片段不会重新提交。'
                    interrupted.append(job)
                JOBS[job['id']] = job
            except (ValueError, KeyError, TypeError):
                continue
    for job in interrupted:
        checkpoint(job)


restore_jobs()
class JobCancelled(ModelError):pass
PLATFORMS=('小红书','抖音','快手')
FORMS=('photo','poster','video')
LIMIT=70*1024*1024
STRATEGY={'小红书':'生活场景、真实细节、轻量种草标题，正文自然分享，3:4组图。','抖音':'前三秒明确利益点、动态大字、节奏清晰、真实到店行动。','快手':'店主口语表达、实拍细节、自然节奏、同城邀请。'}
def rules_for(platform):
    defaults={'image_width':1080,'image_height':1440,'vertical_width':1080,'vertical_height':1920,'horizontal_width':1920,'horizontal_height':1080,'title_limit':20 if platform=='小红书' else 60,'body_limit':1000}
    custom=SETTINGS.get('platform_rules',{}).get(platform,{})
    for k,v in custom.items():
        if k in defaults and isinstance(v,int):
            if k.endswith(('width','height')) and 256<=v<=2160 and v%2==0:defaults[k]=v
            elif k.endswith('limit') and 1<=v<=5000:defaults[k]=v
    return defaults
FONT=SETTINGS.get('font_path') or next((str(p) for p in [Path('/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'),Path('C:/Windows/Fonts/msyh.ttc'),Path('/System/Library/Fonts/PingFang.ttc')] if p.exists()),'')
def url(j,name):return '/generated/'+j['id']+'/'+name
def file(j,name):return STORE/j['id']/name
def write(j,name,data):
    path=file(j,name);path.parent.mkdir(parents=True,exist_ok=True)
    tmp=path.with_suffix(path.suffix+'.tmp');tmp.write_bytes(data);tmp.replace(path);return url(j,name)
def cm_provider():
    video=BRIDGE.models.get('video')
    return isinstance(video,dict) and video.get('adapter')=='cmrouter_video'


def cap():
    ffmpeg = has_media_tools()
    font_ready = bool(FONT and Path(FONT).is_file())
    return {
        'connected': True,
        'models': {k: (False if k=='video' and cm_provider() else BRIDGE.ready(k))
                   for k in ('text','image','image_edit','video','speech','asr','vision')},
        'ffmpeg': ffmpeg, 'font': font_ready, 'local_materials': True,
        'local_cut': ffmpeg and font_ready, 'storyboard': True,
        'max_video_duration': 15, 'image_size': [1080,1440],
        'platform_rules': {p: rules_for(p) for p in PLATFORMS}, 'persistent_jobs': True,
    }


def get_required(req):
    fs = req['formats']
    rows = req.get('storyboard')
    keys = {'text'}
    if 'photo' in fs or 'poster' in fs or ('video' in fs and not rows):
        keys.add('image_edit' if req['image_mode'] == 'reference_edit' else 'image')
    if 'video' in fs:
        keys.add('asr' if req.get('voice')=='保留原声' else 'speech')
        if rows:
            if any(s['source'] in ('text', 'image') for s in rows):
                keys.add('video')
        elif not req.get('source_videos'):
            keys.add('video')
    return keys
def nonempty(value,name,limit=1000):
    if not isinstance(value,str) or not value.strip():raise ModelError(name+'不能为空')
    return value.strip()[:limit]
def user_text(value,name,limit,required=True):
    if not isinstance(value,str):raise ModelError(name+'格式错误')
    value=value.strip()
    if required and not value:raise ModelError(name+'不能为空')
    if len(value)>limit:raise ModelError(f'{name}最多 {limit} 字，请缩短后再保存')
    return value
def image_data(s):
    if not s:return None
    mime,b=data_parts(s)
    if not mime.startswith('image/') or len(b)>15*1024*1024:raise ModelError('实拍图片需为15MB以内图片')
    try:
        im=Image.open(io.BytesIO(b))
        if im.width*im.height>40_000_000:raise ModelError('图片像素过大')
        im.load()
        return ImageOps.exif_transpose(im).convert('RGBA')
    except ModelError:raise
    except Exception:raise ModelError('无法解码图片素材')
def validate_req(req, *, local=False):
    if not isinstance(req,dict):raise ModelError('请求格式错误')
    p=req.get('platform')
    if p not in PLATFORMS:raise ModelError('目标平台不支持')
    fs=req.get('formats')
    if not isinstance(fs,list) or any(f not in FORMS for f in fs):raise ModelError('素材形式无效')
    req['formats']=list(dict.fromkeys(fs));req['facts']=req.get('facts') or {}
    if not isinstance(req['facts'], dict) or not isinstance(req.get('edits', {}), dict):
        raise ModelError('门店信息或文案格式错误')
    req['facts']['subject']=user_text(req['facts'].get('subject',''),'商品/服务名称',120)
    req['count']=int(req.get('count',3))
    if req['count'] not in (3,4,5,6):raise ModelError('组图数量须为3至6张')
    requested_duration = req.get('duration',15)
    if type(requested_duration) is float and not requested_duration.is_integer():
        raise ModelError('视频时长应为整秒')
    req['duration']=int(requested_duration)
    if not 3 <= req['duration'] <= 15:
        raise ModelError('视频时长须为 3 至 15 秒')
    if req.get('ratio','9:16') not in ('9:16','16:9'):raise ModelError('视频比例无效')
    req['ratio']=req.get('ratio','9:16')
    req['image_mode']=req.get('image_mode','preserve' if req.get('source_image') else 'text')
    if req['image_mode'] not in ('preserve','reference_edit','text'):raise ModelError('图片制作模式无效')
    pictures = 'photo' in fs or 'poster' in fs
    legacy_video = 'video' in fs and not req.get('storyboard')
    if (pictures or legacy_video) and req['image_mode'] in ('preserve','reference_edit') and not req.get('source_image') and not req.get('source_images'):
        raise ModelError('商品保真/参考精修必须上传原始实拍')
    images=req.get('source_images',[])
    if not isinstance(images,list) or len(images)>6:raise ModelError('最多选择6张商品图')
    if not images and req.get('source_image'):images=[req['source_image']]
    for im in images:image_data(im)
    req['source_images']=images
    if images:req['source_image']=images[0]
    if req.get('replacement_image'):image_data(req['replacement_image'])
    vids=req.get('source_videos',[])
    if not isinstance(vids,list) or len(vids)>3:raise ModelError('最多选择3条视频')
    if not vids and req.get('source_video'):vids=[req['source_video']]
    total=0
    for v in vids:
        mt,raw=data_parts(v);total+=len(raw)
        if not mt.startswith('video/') or len(raw)>30*1024*1024:raise ModelError('单条原始视频须为30MB以内视频')
    if total>30*1024*1024:raise ModelError('所选视频合计须为30MB以内')
    req['source_videos']=vids
    if vids:req['source_video']=vids[0]
    if 'video' in fs and (local or 'storyboard' in req):
        validate_storyboard(req, local=local)
    if local:
        if pictures and not images:
            raise ModelError('制作图文或海报请先选一张本店照片')
        if not isinstance(req.get('local_copy', {}), dict):
            raise ModelError('本地文案格式错误')
        copies = req.get('local_copies', {})
        if not isinstance(copies, dict) or any(not isinstance(c, dict) for c in copies.values()):
            raise ModelError('分平台文案格式错误')
        req['image_mode'] = 'preserve'
    else:
        concept = (pictures or legacy_video) and req['image_mode'] == 'text'
        if 'video' in fs and req.get('storyboard'):
            concept |= any(s['source'] == 'text' for s in req['storyboard'])
        if concept and req.get('concept_ack') is not True:
            raise ModelError('纯文字生成须确认画面为创意示意，不得冒充实拍')
        required=get_required(req)
        if 'video' in required and cm_provider():
            raise ModelError('请先在电脑端「AI 视频试片」生成片段，再将它作为视频素材导入。')
        missing = sorted(k for k in required if not BRIDGE.ready(k))
        if missing:
            raise ModelError('模型未配置：' + ', '.join(missing))
    if fs and not cap()['font']:raise ModelError('未配置可用中文字体 font_path')
    if 'video' in fs and not has_media_tools():raise ModelError('视频合成需要安装 FFmpeg 和 ffprobe')
    return req
def setstate(j,status=None,stage=None,progress=None,error=None):
    with LOCK:
        if status is not None:j['status']=status
        if stage is not None:j['stage']=stage
        if progress is not None:j['progress']=progress
        if error is not None:j['error']=error
        if j.get('cancel_requested') and status not in ('cancelled','failed'):
            j['status']='cancelled';j['stage']='已停止后续制作';checkpoint(j);raise JobCancelled('任务已取消')
        checkpoint(j)
def prompt_plan(r):
    return ('你是本地商家营销策划。只依据已确认事实写内容。禁止虚构售价、优惠、库存、销量、顾客评价、效果、日期或实际商品外观。'
      +STRATEGY[r['platform']]+'。输出纯JSON，不要Markdown。为每个选中的素材形式独立写发布文案，form_copies 为含 photo、poster、video 键的对象，各值均为 title、body、tags；图文偏分享、海报突出活动、视频匹配口播。所有图片/视频prompt要描述真实或创意背景场景、光线及构图，不要让图像模型生成文字。'
      +'返回字段：title（小红书≤20字）,body,tags（字符串）,visuals（'+str(r['count'])+'个字符串，分别为首图、实物细节、到店信息和后续角度的画面指导）,poster_prompt,cover_prompt,video_prompt（'+str(r['duration'])+'秒分镜画面）,voice_script（能在'+str(r['duration'])+'秒内说完，中文约每秒2-3字）,captions（依次列出与口播一致的短句字符串数组）。“图文/海报/视频”未选的字段仍可输出空字符串。纯文字创意只生成概念或氛围，不冒充真实商品。'
      +'\n商家确认信息：'+json.dumps(r['facts'],ensure_ascii=False)+'\n创作要求：'+json.dumps({k:r.get(k) for k in ('formats','image_mode','style','voice','ratio','edits') if k!='edits'},ensure_ascii=False)+'\n创作策略（仅作写法建议，不得引入未确认事实）：'+str(r.get('strategy',''))[:1200]+'\n本轮已确认文案调整（如有）：'+json.dumps({k:v for k,v in r.get('edits',{}).items() if k in ('title','body','tags','headline','voice')},ensure_ascii=False))
def plan(r):
    instruction = prompt_plan(r)
    if 'video' in r['formats'] and r.get('storyboard'):
        instruction += '\n已确认分镜，按镜头内容撰写发布文案，不改写分镜：' + json.dumps(r['storyboard'], ensure_ascii=False)
    data=BRIDGE.call('text',{'prompt':instruction})
    if not isinstance(data,dict):raise ModelError('文案模型返回结构不正确')
    e=r.get('edits',{})
    for k in ('title','body','tags'):
        if k in e and isinstance(e[k],str):data[k]=e[k]
    for k in ('title','body','tags'):
        if not isinstance(data.get(k),str):raise ModelError('文案模型缺少字段：'+k)
    rule=rules_for(r['platform'])
    data['title']=nonempty(data['title'],'作品标题',rule['title_limit'])
    data['body']=nonempty(data['body'],'作品文案',rule['body_limit']);data['tags']=data['tags'][:250]
    fc=data.get('form_copies') if isinstance(data.get('form_copies'),dict) else {}
    data['form_copies']={}
    for f in r['formats']:
        v=fc.get(f)
        if not isinstance(v,dict) or not all(isinstance(v.get(k),str) and v[k].strip() for k in ('title','body')) or not isinstance(v.get('tags'),str):
            v=BRIDGE.call('text',{'prompt':prompt_plan(r)+'\n仅为当前素材 '+f+' 写独立发布文案，只返回 title、body、tags 三个字符串字段。'})
        if not isinstance(v,dict) or not all(isinstance(v.get(k),str) for k in ('title','body','tags')):raise ModelError('缺少'+f+'独立文案')
        v={k:e[k] if isinstance(e.get(k),str) else v[k] for k in ('title','body','tags')}
        data['form_copies'][f]={'title':nonempty(v['title'],'标题',rule['title_limit']),'body':nonempty(v['body'],'正文',rule['body_limit']),'tags':v['tags'][:250]}
    if 'photo' in r['formats'] and (not isinstance(data.get('visuals'),list) or len(data['visuals'])<r['count'] or not all(isinstance(x,str) and x.strip() for x in data['visuals'][:r['count']])):raise ModelError('文案模型未返回完整组图指导')
    if 'poster' in r['formats']:nonempty(data.get('poster_prompt'),'海报创作指导')
    if 'video' in r['formats'] and not r.get('storyboard'):
        for k in ('cover_prompt','video_prompt','voice_script'):nonempty(data.get(k),'文本模型 '+k)
        if e.get('voice'):data['voice_script']=nonempty(e['voice'],'口播文案',300)
        if len(data['voice_script'])>r['duration']*5:raise ModelError('口播过长，请缩短后重试')
        if not isinstance(data.get('captions'),list) or not all(isinstance(x,str) for x in data['captions']):raise ModelError('文本模型字幕结构无效')
    return data


def rewrite_storyboard(req):
    rows = req.get('storyboard')
    if req.get('platform') not in PLATFORMS or not isinstance(rows, list) or not 1 <= len(rows) <= 5:
        raise ModelError('请选择平台并提供 1 至 5 个镜头')
    draft = []
    for row in rows:
        if not isinstance(row, dict) or type(row.get('duration')) is not int or not 1 <= row['duration'] <= 15:
            raise ModelError('每个镜头须有有效时长')
        draft.append({
            'role': nonempty(row.get('role'), '镜头名称', 30),
            'prompt': nonempty(row.get('prompt'), '画面内容', 180),
            'voice': str(row.get('voice', ''))[:80],
            'duration': row['duration'],
            'max_chars': row['duration'] * 5,
        })
    if not 3 <= sum(s['duration'] for s in draft) <= 15:
        raise ModelError('镜头总时长须为 3 至 15 秒')
    details = {'platform': req['platform'], 'style': str(req.get('style', ''))[:200],
               'facts': req.get('facts', {}), 'storyboard': draft}
    prompt = ('按原有顺序逐镜润色本地门店的短视频脚本。保留商品、价格、条件等已确认信息，'
              '不编造效果、时间、优惠及镜头里没有的内容。只返回 JSON 对象，storyboard 为等长数组，'
              '每项只含 role（镜头名）、prompt（画面描述）、voice（口播字幕）三个字符串。'
              '每镜 voice 包含标点在内不得超过该镜 max_chars，适合自然朗读。输入为：'
              + json.dumps(details, ensure_ascii=False))
    result = BRIDGE.call('text', {'prompt': prompt})
    edits = result.get('storyboard') if isinstance(result, dict) else None
    if not isinstance(edits, list) or len(edits) != len(draft):
        raise ModelError('模型返回的镜头数量有误，原分镜已保留')
    output = []
    for i, (original, edit) in enumerate(zip(draft, edits), 1):
        if not isinstance(edit, dict):
            raise ModelError('模型返回的分镜格式有误')
        voice = nonempty(edit.get('voice'), f'第 {i} 镜口播')
        if len(voice) > original['max_chars']:
            raise ModelError(f'第 {i} 镜口播超过 {original["max_chars"]} 个字，请重新改写')
        output.append({'role': nonempty(edit.get('role'), '镜头名称', 30),
                       'prompt': nonempty(edit.get('prompt'), '画面内容', 180), 'voice': voice})
    return {'storyboard': output}
def font(size):
    return ImageFont.truetype(FONT,size,index=int(SETTINGS.get('font_index',0)))
def wrap(draw,s,f,maxpx,maxlines=4):
    lines=[];cur=''
    for ch in s:
        if ch=='\n' or draw.textlength(cur+ch,font=f)>maxpx:
            if cur:lines.append(cur)
            cur='' if ch=='\n' else ch
        else:cur+=ch
    if cur:lines.append(cur)
    if len(lines)>maxlines:lines=lines[:maxlines];lines[-1]=lines[-1][:-1]+'…'
    return lines
def bg_model(r,visual,w,h):
    mode=r['image_mode']
    source=r.get('source_image','')
    style=STRATEGY[r['platform']]+' '+r.get('style','')
    if mode=='preserve':
        instruction='生成无商品主体、无人物、无文字的营销摄影背景和自然光氛围，画面中央保留干净空间放置原始商品实拍。只生成背景。'
        ref=''
    elif mode=='reference_edit':
        instruction='根据提供的真实商品实拍精修背景、光线和构图。尽可能保留商品外观、颜色、包装、规格和品牌，不增加或改变商品。不要生成文字。'
        ref=source
    else:
        instruction='根据文字生成创意宣传氛围或概念画面，不声称是真实商品或真实门店。不要生成可读文字、价格、标志、评价。'
        ref=''
    prompt=instruction+'\n'+style+'\n'+visual
    raw=BRIDGE.call('image_edit' if mode=='reference_edit' else 'image',{'prompt':prompt,'width':w,'height':h,'size':f'{w}x{h}','reference_data_url':ref})
    try:
        im=Image.open(io.BytesIO(raw));im.load()
        if im.width*im.height>40_000_000:raise ModelError('模型图片像素过大')
        return ImageOps.fit(im.convert('RGB'),(w,h),method=Image.Resampling.LANCZOS)
    except ModelError:raise
    except Exception:raise ModelError('图像模型没有返回有效图片')
def render_image(j,r,visual,role,w,h,name,src=None):
    rr={**r,'source_image':src or r.get('source_image','')}
    canvas=bg_model(rr,visual,w,h)
    if rr['image_mode']=='preserve':
        foreground=image_data(rr.get('source_image'))
        if not foreground:raise ModelError('保真模式原图缺失')
        # Source pixels only resized: no model modifies the original subject.
        box=(int(w*.91),int(h*.58))
        fg=ImageOps.contain(foreground,box,method=Image.Resampling.LANCZOS)
        x=(w-fg.width)//2;y=max(int(h*.08),(int(h*.68)-fg.height)//2)
        canvas.paste(fg,(x,y),fg)
    # Real confirmed wording rendered with fonts after model output, not hallucinated by image model.
    d=ImageDraw.Draw(canvas,'RGBA');facts=rr['facts']
    y=int(h*.70);d.rectangle((0,y,w,h),fill=(12,32,49,215))
    pad=int(w*.055);title=rr.get('edits',{}).get('headline') if role in ('cover','poster','cover_image') else None
    title=title or (facts['subject'] if role!='info' else '到店信息')
    title_font=font(max(27,int(w*.057)));body_font=font(max(19,int(w*.032)));price_font=font(max(26,int(w*.052)))
    d.text((pad,y+int(h*.02)),str(facts.get('name',''))[:38],font=body_font,fill='white')
    yy=y+int(h*.061)
    for line in wrap(d,title,title_font,w-2*pad,2):
        d.text((pad,yy),line,font=title_font,fill='white');yy+=title_font.size+7
    if facts.get('price') and role!='detail' and yy+price_font.size<h-int(h*.07):
        d.text((pad,yy),str(facts['price'])[:35],font=price_font,fill='#ffe09c');yy+=price_font.size+8
    info=' · '.join(str(facts.get(k,'')) for k in ('time','condition','place') if facts.get(k))
    for line in wrap(d,info,body_font,w-2*pad,2):
        if yy+body_font.size>h-pad:break
        d.text((pad,yy),line,font=body_font,fill='white');yy+=body_font.size+4
    if rr['image_mode']=='text':d.text((pad,12),'创意示意',font=body_font,fill='white',stroke_width=2,stroke_fill='#19334d')
    buffer=io.BytesIO();canvas.save(buffer,'PNG',optimize=True)
    return write(j,name,buffer.getvalue())
def probe(path):
    try:return json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(path)],stderr=subprocess.DEVNULL,timeout=30))
    except Exception:raise ModelError('模型媒体无法被解码')
def ff(args):
    try:subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y',*map(str,args)],capture_output=True,timeout=180,check=True)
    except Exception:raise ModelError('视频/配音合成失败，请检查模型返回格式及 FFmpeg')
def wav_length(p):return float(probe(p)['format'].get('duration',0))
def captions_for(script,duration):
    seg=[x.strip() for x in re.split(r'[。！？；，、\n]+',script) if x.strip()]
    lines=[]
    for x in seg:
        lines.extend([x[i:i+16] for i in range(0,len(x),16)])
    if not lines:raise ModelError('口播无可用字幕')
    weight=sum(max(len(x),1) for x in lines);t=0
    out=[]
    for i,x in enumerate(lines):
        end=round(duration*(sum(max(len(y),1) for y in lines[:i+1]))/weight,3);out.append((t,end,x));t=end
    return out
def stamp(t):
    ms=round(t*1000);return f'{ms//3600000:02}:{ms//60000%60:02}:{ms//1000%60:02},{ms%1000:03}'
def make_video(j,r,pl):
    out=j['output'];rule=rules_for(r['platform']);w,h=(rule['vertical_width'],rule['vertical_height']) if r['ratio']=='9:16' else (rule['horizontal_width'],rule['horizontal_height']);d=r['duration']
    if not out.get('cover'):
        setstate(j,stage='生成视频封面',progress=67);out['cover']=render_image(j,r,pl['cover_prompt'],'cover_image',w,h,'video_cover.png')
    if not out.get('raw_video'):
        setstate(j,stage='制作视频画面',progress=75)
        if len(r.get('source_videos',[]))>1:
            remaining=d;clips=[];original=r.get('voice')=='保留原声'
            for i,source in enumerate(r['source_videos']):
                if remaining<=.04:break
                rawpath=file(j,f'input_{i}.bin');write(j,f'input_{i}.bin',data_parts(source)[1])
                pr=probe(rawpath);length=float(pr['format'].get('duration',0))
                if not any(x.get('codec_type')=='video' for x in pr['streams']):raise ModelError('所选视频无有效画面')
                if original and not any(x.get('codec_type')=='audio' for x in pr['streams']):raise ModelError('保留原声时所有片段都需有音轨')
                take=min(remaining,length);remaining-=take;clip=file(j,f'clip_{i}.mp4')
                ff(['-i',rawpath,'-t',take,'-vf',f'scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,setsar=1','-r','25','-c:v','libx264','-pix_fmt','yuv420p',*(['-c:a','aac','-ar','44100','-ac','1'] if original else ['-an']),clip]);clips.append(clip)
            if remaining>.05:raise ModelError('实拍片段合计短于所选时长')
            listpath=file(j,'concat.txt');listpath.write_text(''.join("file '"+c.name+"'\n" for c in clips),encoding='utf-8')
            joined=file(j,'joined.mp4');ff(['-f','concat','-safe','1','-i',listpath,'-c','copy',joined]);raw=joined.read_bytes()
        elif r.get('source_video'):raw=data_parts(r['source_video'])[1]
        else:
            ref=r.get('source_image','') if r['image_mode']!='text' else ''
            raw=BRIDGE.call('video',{'prompt':pl['video_prompt']+'。保持已确认商品外观，不伪造真实顾客或价格，不在画面中直接绘制文字。','width':w,'height':h,'size':f'{w}x{h}','duration':d,'reference_data_url':ref})
        p=file(j,'raw_video.bin');write(j,'raw_video.bin',raw);pr=probe(p)
        if not any(x.get('codec_type')=='video' for x in pr.get('streams',[])):raise ModelError('视频模型没有返回有效视频')
        vt=float(pr['format'].get('duration',0))
        if vt<d-.05:raise ModelError(f'视频模型/实拍仅返回{vt:.1f}秒，短于所选{d}秒；请调整模型或上传足够长度的素材')
        out['raw_video']=url(j,'raw_video.bin')
    if not out.get('audio'):
        setstate(j,stage='生成口播配音',progress=83)
        script=pl['voice_script'];voice=SETTINGS.get('model_voice_map',{}).get(r.get('voice'),r.get('voice','普通话'))
        if r.get('voice')=='保留原声':
            try:
                ff(['-i',file(j,'raw_video.bin'),'-t',d,'-vn','-ac','1','-ar','44100',file(j,'voice.wav')])
            except ModelError:raise ModelError('实拍/模型视频没有可提取的原声，请选择授权配音')
            # Original audio requires ASR for truthful captions.
            if not BRIDGE.ready('asr'):raise ModelError('保留原声需要配置语音转写模型用于字幕')
            au=file(j,'voice.wav').read_bytes();script=BRIDGE.call('asr',{'audio_data_url':'data:audio/wav;base64,'+base64.b64encode(au).decode()});pl['voice_script']=script
        else:
            raw=BRIDGE.call('speech',{'text':script,'voice':voice,'language':r.get('voice','普通话'),'duration':d})
            write(j,'speech.bin',raw);length=wav_length(file(j,'speech.bin'))
            factor=max(1,length/d)
            if factor>1.25:raise ModelError('配音时长超出15秒内视频计划，请缩短口播稿或调整模型语速')
            ff(['-i',file(j,'speech.bin'),'-af',f'atempo={factor:.5f},apad','-t',d,'-ac','1','-ar','44100',file(j,'voice.wav')])
        out['audio']=url(j,'voice.wav')
    setstate(j,stage='合成视频、配音和字幕',progress=92)
    script=pl['voice_script'];segments=captions_for(script,d)
    prefix = '创意示意 · ' if r['image_mode']=='text' else ''
    srt='\n\n'.join(f'{i+1}\n{stamp(a)} --> {stamp(b)}\n{prefix}{txt}' for i,(a,b,txt) in enumerate(segments))+'\n'
    out['subtitles']=write(j,'subtitles.srt',srt.encode('utf-8'))
    # Use soft subtitles in the preview plus standalone SRT. Burn into MP4 with ffmpeg's subtitle filter when available.
    # Output trusted local path (generated UUID), font family name set by configuration.
    ass_font=SETTINGS.get('subtitle_font_family','Noto Sans CJK SC')
    # Use relative path and working directory-free safe UUID path; escape ':' on Windows.
    subpath=str(file(j,'subtitles.srt')).replace('\\','/').replace(':','\\:').replace("'", "\\'")
    filterstr=f"scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,subtitles='{subpath}':force_style='FontName={ass_font},FontSize=20,Alignment=2,MarginV=40'"
    ff(['-i',file(j,'raw_video.bin'),'-i',file(j,'voice.wav'),'-t',d,'-map','0:v:0','-map','1:a:0','-vf',filterstr,'-r','25','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart',file(j,'video.mp4')])
    info=probe(file(j,'video.mp4'));v=next(x for x in info['streams'] if x.get('codec_type')=='video')
    if (v.get('width'),v.get('height'))!=(w,h) or float(info['format'].get('duration',999))>d+.05:raise ModelError('合成视频规格校验失败')
    out['video']=url(j,'video.mp4');out['voice_script']=pl['voice_script'];out['caption_note']='字幕按口播文字时长分配，需人工校对；已合成至视频。'
def produce_video(j):
    req = j['request']
    if not req.get('storyboard'):
        return make_video(j, req, j['plan'])
    previous_id = req.get('reuse_job_id')
    previous = JOBS.get(previous_id) if isinstance(previous_id, str) else None
    if previous and (previous.get('owner') != j.get('owner') or previous['status'] != 'completed' or previous.get('local', False) != j.get('local', False)):
        previous = None
    render_storyboard(
        j, store=STORE, font_path=FONT, rules=rules_for(req['platform']),
        progress=lambda stage, pct: setstate(j, stage=stage, progress=pct),
        bridge=None if j.get('local') else BRIDGE,
        voice_map=SETTINGS.get('model_voice_map', {}), reuse=previous,
    )


def produce_image(j, role, filename, visual, source, index=None):
    req = j['request']
    rules = rules_for(req['platform'])
    size = (rules['image_width'], rules['image_height'])
    if j.get('local'):
        picture = compose_photo(image_data(source), req, role, index, size, font)
        return write(j, filename, picture)
    return render_image(j, req, visual, role, *size, filename, source)


def run_job(j):
    if j.get('request',{}).get('project',{}).get('parts') and j['request']['duration']>15:
        return video_series.run(sys.modules[__name__],j)
    if j.get('kind')=='cm_clip':
        return run_cm_clip(j)
    if j.get('kind')=='cm_i2v':
        return run_cm_i2v(j)
    r=j['request'];out=j['output']
    local = j.get('local', False)
    try:
        if not local and cm_provider() and 'video' in get_required(r):
            raise ModelError('此任务需要原视频供应商。丛茂智算仅通过「AI 视频试片」单独提交。')
        setstate(j,'running','整理本地文案' if local else '生成平台文案与创作计划',5,'')
        if not j.get('plan'):
            j['plan'] = local_plan(r, rules_for(r['platform'])) if local else plan(r)
        pl=j['plan'];out['copy']={k:pl[k] for k in ('title','body','tags')};out['copies']=pl.get('form_copies',{});out['voice_script']=pl.get('voice_script','')
        out['local_materials'] = local
        out['model_generated'] = not local
        fs=r['formats'];out.setdefault('images',[])
        setstate(j,stage='文案完成',progress=20)
        if 'photo' in fs:
            if len(out['images'])!=r['count']:out['images']=[None]*r['count']
            roles=['cover','detail','info','detail','detail','info']
            for i in range(r['count']):
                if out['images'][i]:continue
                setstate(j,stage=f'生成组图 {i+1}/{r["count"]}',progress=20+int(29*i/r['count']))
                images=r.get('source_images',[]);src=(r.get('replacement_image') if i==1 else None) or (images[i%len(images)] if images else None)
                visual = None if local else pl['visuals'][i]
                out['images'][i] = produce_image(j, roles[i], f'image_{i+1}.png', visual, src, i)
                checkpoint(j)
        if 'poster' in fs and not out.get('poster'):
            setstate(j,stage='生成独立推广海报',progress=52)
            out['poster'] = produce_image(j, 'poster', 'poster.png', pl.get('poster_prompt'), r.get('source_image'))
            checkpoint(j)
        if 'video' in fs and not out.get('video'):
            produce_video(j)
            out['local_cut'] = local
        if 'video' in fs:
            out['original_audio']=r.get('voice')=='保留原声'
            out['ai_voice']=bool(out.get('audio') and not local and not out['original_audio'])
            if out['ai_voice'] and 'AI 配音' not in out.get('caption_note',''):
                out['caption_note']='本片使用 AI 配音。'+out.get('caption_note','')
        out['image_mode']=r['image_mode'];out['requires_review']=True
        out['video_duration']=r['duration'] if 'video' in fs else None
        setstate(j,'completed','成套素材已生成，待商家核验',100)
    except JobCancelled:pass
    except (ModelError,ValueError,KeyError) as e:setstate(j,'failed','制作中断，可重试未完成项',error=str(e)[:400])
    except Exception as e:
        print('job error:',type(e).__name__,flush=True);setstate(j,'failed','制作中断，可重试未完成项',error='本地处理异常，请检查素材、模型配置或服务日志')
    finally:
        with LOCK:
            if j['status'] in ('completed','failed','cancelled') and j['request'] is r:
                j['request']=compact_request(r)
def finish_sound(job):
    plan=job['request'].get('audio')
    if plan and plan.get('native'):
        out=job['output']
        out.update(sound_plan=plan,has_soundtrack=False,native_audio=False)
        try:
            out['native_audio']=any(s['codec_type']=='audio' for s in probe(file(job,'video.mp4'))['streams'])
            if job.get('missing_audio'):
                out['sound_notice']='以下片段未返回音轨：'+ '、'.join(map(str,job['missing_audio']))+'。请试听，未另行配音。'
            elif job['request']['sound'] and not out['native_audio']:
                out['sound_notice']='Seedance 未返回音轨，可在生成记录中调整声音，未另行配音。'
        except Exception:
            out['sound_notice']='音轨检测失败，请播放核对。未另行配音。'
        return
    if plan:
        setstate(job,stage='正在合成声音',progress=98)
        soundtrack.render(sys.modules[__name__],job,plan)


def create_cm_clip(payload,owner=None,reserve=None,*,duration=4,ratio='16:9',sound=False,client_store='',subject='',audio=None,project=None,shared_video=False):
    """One paid action, one local id. Never infer authorization from a demo request."""
    if set(payload)!={'prompt','request_id','confirm_cost'} or payload.get('confirm_cost') is not True:
        raise ModelError('仅支持文字试片。请先预览并确认提交一次计费任务。')
    token=payload.get('request_id')
    if not isinstance(token,str) or not re.fullmatch('[A-Za-z0-9_-]{5,96}',token):
        raise ModelError('试片请求编号无效')
    if type(duration)!=int or not 4<=duration<=(90 if project else 15) or ratio not in ('16:9','9:16'):
        raise ModelError('文字试片支持 4–15 秒横屏或竖屏')
    prompt=user_text(payload['prompt'],'画面描述',800)
    if not cm_provider():
        raise ModelError('未选择丛茂智算视频服务')
    with LOCK:
        prior=next((j for j in JOBS.values() if j.get('kind')=='cm_clip' and j.get('owner')==owner
                    and j['request'].get('request_id')==token),None)
        if prior:
            if shared_video and not prior.get('shared_video'):
                raise ModelError('该请求编号已使用，请重新创建视频')
            if prompt!=prior['request'].get('prompt') or duration!=prior['request'].get('duration') or ratio!=prior['request'].get('ratio'):
                raise ModelError('同一编号已提交其他内容，请先核对历史任务')
            return prior
        if not BRIDGE.ready('video'):
            raise ModelError('视频接口未配置，可以先预览参数。未向平台提交。')
        if not has_media_tools():raise ModelError('缺少本地视频检查组件，未提交任务')
        job={'id':uuid.uuid4().hex,'kind':'cm_clip','owner':owner,'local':False,
             'request':{'prompt':prompt,'request_id':token,'duration':duration,'ratio':ratio,'sound':sound,'audio':audio,'project':project or {},
                        'client_store':client_store,'facts':{'subject':subject or '文字视频'}},
             'status':'queued','stage':'等待提交试片','progress':0,'error':'','output':{},
             'created':time.time()}
        if shared_video:job['shared_video']=True
        with reserve(False) if reserve else nullcontext():
            checkpoint(job)
        JOBS[job['id']]=job
        POOL.submit(copy_context().run,run_job,job)
        return job


def run_cm_clip(job):
    def ticket(task_id):
        with LOCK:
            job['cm_ticket']=task_id
            setstate(job,stage='已取得试片任务号',progress=15)

    def progress(attempt):
        setstate(job,stage=f'正在查询原任务 · 第 {attempt} 次',progress=min(88,15+attempt))

    try:
        if not cm_provider() or not BRIDGE.ready('video'):
            raise ModelError('当前没有可用的丛茂智算连接')
        previous=job.get('cm_ticket')
        setstate(job,'running','继续查询试片' if previous else '提交文字试片',10,'')
        raw=BRIDGE.call('video',dict(prompt=soundtrack.prompt(job['request']),duration=job['request']['duration'],ratio=job['request']['ratio'],
                                     on_ticket=ticket,on_progress=progress,resume_task_id=previous,scene_sound=job['request'].get('sound',False)))
        setstate(job,stage='校验下载的视频',progress=95)
        path=file(job,'video.mp4')
        path.parent.mkdir(parents=True,exist_ok=True)
        tmp=path.with_suffix('.part')
        try:
            tmp.write_bytes(raw)
            info=probe(tmp)
            if not any(s.get('codec_type')=='video' and s.get('width') and s.get('height')
                       for s in info.get('streams',[])):
                raise ModelError('返回的 MP4 缺少可播放的视频轨道')
            length=float(info.get('format',{}).get('duration') or 0)
            if not 0<length<60:raise ModelError('试片时长无效，请核对平台输出')
            tmp.replace(path)
        finally:
            tmp.unlink(missing_ok=True)
        job['output']={'video':url(job,'video.mp4'),'reference':url(job,'reference.png'),'model_generated':True,'video_duration':length,
                       'requires_review':True,'ai_voice':False}
        finish_sound(job)
        setstate(job,'completed','试片已下载',100)
    except JobCancelled:
        pass
    except VideoTerminalError as exc:
        job['cm_terminal']=True
        setstate(job,'failed','平台任务已结束',error=str(exc))
    except Exception as exc:
        reason=str(exc) if isinstance(exc,ModelError) else '试片处理失败'
        hint='可继续查询原任务，无需重新生成。' if job.get('cm_ticket') else '没有取得任务号，请先核对平台记录，避免重复计费。'
        setstate(job,'failed','试片中断',error=reason[:220]+'。'+hint)


def i2v_spec():
    return cm_i2v.spec(SETTINGS.get('cm_i2v'))

def create_cm_i2v(payload,owner=None,reserve=None,*,sound=False,audio=None,project=None,shared_video=False):
    if not isinstance(payload,dict) or set(payload)-{'shot_title','duration','ratio'}!={'prompt','subject','image','request_id','client_store','confirm_cost'} or payload.get('confirm_cost') is not True:
        raise ModelError('请提供商品参考图及拍摄要求，并确认本次可能计费')
    cfg=SETTINGS.get('cm_i2v') or {}
    duration=payload.get('duration',cfg.get('duration'))
    ratio=payload.get('ratio',cfg.get('ratio'))
    if 'duration' in payload or 'ratio' in payload:
        if cfg.get('model')!='doubao-seedance-2-0-260128':
            raise ModelError('当前模型不支持自定义时长和画幅')
        if type(duration) is not int or not 4<=duration<=(90 if project else 15) or ratio not in ('16:9','9:16','1:1','3:4'):
            raise ModelError('每段需为 4–15 秒，画幅请选择 16:9、9:16、1:1 或 3:4')
    token=payload['request_id']
    if not isinstance(token,str) or not re.fullmatch('[A-Za-z0-9_-]{5,96}',token):
        raise ModelError('试片请求编号无效')
    subject=user_text(payload['subject'],'商品或服务',48)
    prompt=user_text(payload['prompt'],'画面要求',4096)
    title=user_text(payload.get('shot_title','商品展示'),'镜头名称',24)
    branch=user_text(payload['client_store'],'门店编号',50)
    image=payload['image']
    images=image if isinstance(image,list) else [image]
    if not 1<=len(images)<=3 or any(not isinstance(x,str) or len(x)>21*1024*1024 for x in images):
        raise ModelError('请提供 1–3 张不超过 15 MiB 的图片')
    image=json.dumps(images) if len(images)>1 else images[0]
    digest=hashlib.sha256((subject+'\0'+prompt+'\0'+branch+'\0'+image).encode()).hexdigest()
    with LOCK:
        prior=next((j for j in JOBS.values() if j.get('kind')=='cm_i2v' and j.get('owner')==owner and j['request'].get('request_id')==token),None)
        if prior:
            if shared_video and not prior.get('shared_video'):
                raise ModelError('该请求编号已使用，请重新创建视频')
            if (prior['request'].get('input_hash')!=digest or
                    any(k in payload and prior['request'].get(k)!=payload[k] for k in ('duration','ratio'))):
                raise ModelError('该请求编号已有其他内容，请先核对任务记录')
            return prior
        cfg=SETTINGS.get('cm_i2v')
        issue=cm_i2v.problem(cfg)
        if issue:raise ModelError(issue)
        if not has_media_tools():raise ModelError('缺少本地视频校验组件，未提交任务')
        if len(images)>1 and not cm_i2v.multi(cfg):raise ModelError('服务未开通多图参考，未提交')
        def normalize(image):
            im=image_data(image)
            if im is None or min(im.size)<240:raise ModelError('参考图太小，建议短边至少480像素')
            # Strip EXIF/private metadata and bound image size before transmission.
            im.thumbnail((2048,2048));rgb=Image.new('RGB',im.size,'white');rgb.paste(im,mask=im.getchannel('A'))
            buf=io.BytesIO();rgb.save(buf,'JPEG',quality=92)
            return 'data:image/jpeg;base64,'+base64.b64encode(buf.getvalue()).decode()
        refs=[normalize(x) for x in images]
        normalized=refs[0]
        camera='参考图主体：'+subject+'。画面要求：'+prompt+'\n保持原图主体和标识一致。字幕和价格由后期添加，不在画面上生成文字。'
        j={'id':uuid.uuid4().hex,'kind':'cm_i2v','owner':owner,'local':False,'protocol_hash':cm_i2v.fingerprint(cfg),
           'request':{'request_id':token,'facts':{'subject':subject},'prompt':camera,'source_image':normalized,'source_images':refs,'input_hash':digest,
                      'client_store':branch,'shot_title':title,'camera_note':prompt,'sound':sound,'audio':audio,'project':project or {},'duration':duration,'ratio':ratio,'resolution':cfg['resolution']},
           'status':'queued','stage':'等待提交图生视频','progress':0,'error':'','output':{},'created':time.time()}
        if shared_video:j['shared_video']=True
        with reserve(False) if reserve else nullcontext():checkpoint(j)
        JOBS[j['id']]=j
        POOL.submit(copy_context().run,run_job,j)
        return j

def review_frames(path,ref_path):
    from PIL import ImageStat,ImageChops
    try:
        frames=subprocess.run(['ffmpeg','-nostdin','-v','error','-protocol_whitelist','file','-i',str(path),
            '-vf','fps=2,scale=48:48','-frames:v','30','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],
            capture_output=True,timeout=15,check=True).stdout
        size=48*48*3
        images=[Image.frombytes('RGB',(48,48),frames[i:i+size]) for i in range(0,len(frames)-size+1,size)]
        if len(images)<2:return ['可抽检帧不足，请人工核对']
        with Image.open(ref_path) as im:ref=ImageStat.Stat(im.convert('RGB').resize((48,48))).mean
        changes=[sum(ImageStat.Stat(ImageChops.difference(x,y)).mean)/3 for x,y in zip(images,images[1:])]
        colors=[ImageStat.Stat(x).mean for x in images]
        warnings=[]
        if max(changes)<2:warnings.append('抽检画面变化很小，请确认是否像静态照片')
        if max(changes)>70:warnings.append('存在画面突变，请检查闪烁或跳帧')
        if any(sum(abs(x-y) for x,y in zip(ref,c))/3>55 for c in colors):warnings.append('与参考图的整体颜色差异较大，请核对商品和背景')
        if any(sum(c)/3<22 or sum(c)/3>238 for c in colors):warnings.append('存在极暗或极亮画面，请复核曝光')
        return warnings
    except (OSError,ValueError,subprocess.SubprocessError):
        return ['自动抽检不可用，请完整观看并核对商品']

def run_cm_i2v(job):
    r=job['request']
    def ticket(task_id):
        with LOCK:
            job['cm_ticket']=task_id
            setstate(job,stage='已取得图生视频任务号',progress=15)
    def progress(attempt):
        setstate(job)
    def upstream_status(stage,percent):
        setstate(job,stage=stage,progress=percent)
    def before():
        setstate(job,stage='提交真实图生视频',progress=12)
        if BRIDGE.before_request:BRIDGE.before_request('cm_i2v')
    try:
        cfg=SETTINGS.get('cm_i2v')
        if cm_i2v.fingerprint(cfg)!=job.get('protocol_hash'):
            raise ModelError('图生视频接口配置已变更，恢复原配置后再续查')
        cfg={**cfg,'duration':r['duration'],'ratio':r['ratio']}
        if r.get('sound'):
            cfg=deepcopy(cfg)
            cfg['request'].setdefault('metadata',{})['generate_audio']=True
        setstate(job,'running','继续查询原任务' if job.get('cm_ticket') else '校验参考图',10,'')
        ref_path=file(job,'reference.png')
        if not ref_path.exists():
            ref=Image.open(io.BytesIO(data_parts(r['source_image'])[1]))
            ref_bytes=io.BytesIO();ref.convert('RGB').save(ref_bytes,format='PNG')
            write(job,'reference.png',ref_bytes.getvalue())
        raw=cm_i2v.make(cfg,{'prompt':soundtrack.prompt(r),'references':r.get('source_images'),'reference_data_url':r.get('source_image','')},
                       before,ticket,progress,job.get('cm_ticket'),upstream_status)
        setstate(job,stage='下载并检查成片',progress=95)
        path=file(job,'video.mp4');path.parent.mkdir(parents=True,exist_ok=True)
        tmp=path.with_suffix('.part')
        try:
            tmp.write_bytes(raw);info=probe(tmp)
            video=next((x for x in info.get('streams',[]) if x.get('codec_type')=='video'),None)
            length=float(info.get('format',{}).get('duration') or 0)
            if not video or not 2.9<=length<=15.2 or min(video.get('width',0),video.get('height',0))<240:
                raise ModelError('成片时长或分辨率无效，不能交付')
            if abs(length-cfg['duration'])>1:raise ModelError('实际视频时长与已核实的试片规格不符')
            target_w,target_h=map(int,cfg['ratio'].split(':'))
            if abs(video['width']/video['height']/(target_w/target_h)-1)>.05:raise ModelError('实际宽高比与已核实的试片规格不符')
            if video.get('codec_name')!='h264':raise ModelError('视频编码不是 H.264，请核对上游输出格式')
            tmp.replace(path)
        finally:tmp.unlink(missing_ok=True)
        job['output']={'video':url(job,'video.mp4'),'reference':url(job,'reference.png'),'model_generated':True,'video_duration':length,'width':video['width'],
                       'height':video['height'],'requires_review':True,'review_flags':review_frames(path,ref_path)}
        finish_sound(job)
        setstate(job,'completed','图生视频已下载，待商家对照原图核验',100)
    except JobCancelled:pass
    except cm_i2v.PollingPaused:
        job['polling_wait']=True
        setstate(job,'queued','服务暂停，启动后自动继续查询原任务',error='')
    except VideoTerminalError as exc:
        job['cm_terminal']=True
        setstate(job,'failed','平台任务已结束',error=str(exc))
    except Exception as exc:
        reason=str(exc) if isinstance(exc,ModelError) else '图生视频处理失败'
        hint='可继续查询原任务，不会重复生成。' if job.get('cm_ticket') else '未取得任务号，须核对平台记录，避免重复计费。'
        setstate(job,'failed','图生视频中断',error=reason[:210]+'。'+hint)
    finally:
        with LOCK:
            if job['status'] in ('completed','failed','cancelled'):
                job['request']=compact_request(r)

def create_job(req, *, local=False, owner=None, reserve=None):
    if not isinstance(req, dict):
        raise ModelError('任务内容格式错误')
    token=req.get('request_id')
    if token and isinstance(token,str):
        with LOCK:
            prior=next((j for j in JOBS.values() if not j.get('kind') and j.get('owner')==owner and j.get('local',False)==local and j['request'].get('request_id')==token),None)
            if prior:return prior
    req=validate_req(req, local=local);jid=uuid.uuid4().hex
    j={'id':jid,'local':local,'status':'queued','stage':'等待制作','progress':0,'error':'','request':req,'output':{},'created':time.time()}
    j['owner']=owner
    baseid=req.get('base_job_id');idx=req.get('regenerate_index')
    if baseid is not None:
        base=JOBS.get(baseid)
        if (not base or base.get('kind') or base.get('owner') != owner or base['status'] != 'completed' or base.get('local', False) != local
                or 'photo' not in req['formats'] or type(idx) is not int or not 0 <= idx < req['count']
                or any(base['request'][key] != req[key] for key in ('platform','count','facts','formats'))):
            raise ModelError('不能从该版本局部重做，请重新生成当前平台')
        j['plan']=json.loads(json.dumps(base['plan']));j['output']=json.loads(json.dumps(base['output']));j['output']['images'][idx]=None
    with LOCK:
        with reserve(local) if reserve else nullcontext():
            checkpoint(j)
        JOBS[jid]=j
    POOL.submit(copy_context().run,run_job,j);return j
def snapshot(j):
    with LOCK:
        data={k:deepcopy(j[k]) for k in ('id','status','stage','progress','error','output')}
        if j.get('kind') in ('cm_clip','cm_i2v'):
            data.update(project=j['request'].get('project',{}),completed_parts=j.get('completed_parts',0),kind=j['kind'],request_id=j['request']['request_id'],can_resume=cm_can_resume(j))
            if j['kind']=='cm_i2v':data.update(shot_title=j['request'].get('shot_title'),camera_note=j['request'].get('camera_note'),client_store=j['request'].get('client_store'),subject=j['request'].get('facts',{}).get('subject'),created=j['created'])
        return data


def video_history(jobs,store,group,number):
    """Caller holds LOCK and supplies newest-first records scoped to this owner."""
    number=int(number) if re.fullmatch('[1-9][0-9]{0,6}',number) else 1
    rows=[]
    counts=dict(all=0,active=0,completed=0,issue=0)
    for j in jobs:
        if j.get('kind') not in ('cm_i2v','cm_clip'):continue
        if store and str(j['request'].get('client_store',''))!=store:continue
        state=j['status']
        category='active' if state in ('queued','running','cancelling') else 'completed' if state=='completed' else 'issue'
        counts['all']+=1
        counts[category]+=1
        if group in ('all',category):rows.append(j)
    pages=max(1,(len(rows)+11)//12)
    number=min(number,pages)
    results=[]
    for j in rows[(number-1)*12:number*12]:
        record=snapshot(j)
        record.update(created=j['created'],duration=j['request'].get('duration'),ratio=j['request'].get('ratio'))
        if j['kind']=='cm_clip':
            record.update(client_store=j['request'].get('client_store',''),subject=j['request'].get('facts',{}).get('subject','文字视频'))
        results.append(record)
    return dict(jobs=results,counts=counts,page=number,pages=pages)


def ai_intent(req):
    text=str(req.get('text',''))[:2000];img=req.get('source_image','')
    if img:image_data(img)
    has_vision=bool(img and BRIDGE.ready('vision'))
    prompt='从商家原话提取明确事实；不得推断未说出的价格日期、优惠和商品属性。返回纯JSON：{"subject":"","price":"","time":"","condition":"","place":"","goal":"","selling":"","scene":"","audience":""}。事实不明确留空；后四项作为建议。商家本轮原话：'+text+'\n已确认的事实（只读，除非商家本轮明确更正）：'+json.dumps(req.get('facts',{}),ensure_ascii=False)[:2500]+'\n最近对话：'+json.dumps(req.get('context',[]),ensure_ascii=False)[:4000]+'\n只返回本轮明确提到的新事实或更正，未明确不要覆盖旧事实。'
    if has_vision:
        prompt += '\n图片中可见的商品外观特征可以列入 selling，作为待确认建议。不可根据照片推测价格、时效、成分、库存或功效。'
    d=BRIDGE.call('vision' if has_vision else 'text',{'prompt':prompt,'reference_data_url':img if has_vision else ''})
    if not isinstance(d,dict):raise ModelError('意图模型返回结构不正确')
    return {'facts':{k:str(d[k])[:300] for k in ('subject','price','time','condition','place','goal','selling','scene','audience') if isinstance(d.get(k),str) and d[k].strip()},'vision_used':has_vision}
def add_handoff(z, folder, job, audio_name):
    """Reference files already in the ZIP. Nothing is sent to a provider."""
    out=job['output']
    seconds=out['video_duration']
    copy=out.get('copies',{}).get('video',out['copy'])
    shots=[{'seconds':s['duration'],'visual':s['prompt'],'caption':s['voice'],'voice':s['voice']}
           for s in out.get('storyboard',[])]
    if not shots:
        script=out.get('voice_script','')
        shots=[{'seconds':seconds,'visual':job.get('plan',{}).get('video_prompt') or copy['title'],
                'caption':script,'voice':script}]
    if sum(s['seconds'] for s in shots)!=seconds:
        raise ModelError('分镜时长与成片不一致，请检查后再导出')
    manifest={'version':1,'seconds':seconds,'copy':'copy.json','shots':'shots.json',
              'cover':'视频封面.png' if out.get('cover') else None,
              'voice':audio_name if out.get('audio') and (out.get('ai_voice') or out.get('original_audio')) else None,
              'subtitles':'字幕文件.srt' if out.get('subtitles') else None}
    for name,doc in [('handoff',manifest),('copy',copy),('shots',{'shots':shots})]:
        z.writestr(folder+'/'+name+'.json', json.dumps(doc,ensure_ascii=False,indent=2))


def pack_jobs(ids, owner=None):
    if not ids or len(ids)>3 or any(not re.fullmatch('[0-9a-f]{32}',i) for i in ids):raise ModelError('无效的素材任务')
    jobs=[JOBS.get(i) for i in ids]
    if any(not j or j.get('kind') or j.get('owner')!=owner or j['status']!='completed' for j in jobs):raise ModelError('请先完成对应平台的成套素材制作')
    buffer=io.BytesIO()
    with zipfile.ZipFile(buffer,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=2) as z:
        for j in jobs:
            p=j['request']['platform']+'_'+j['id'][:6];out=j['output'];copy=out['copy']
            z.writestr(p+'/发布文案.txt','\n\n'.join(copy[k] for k in ('title','body','tags')))
            names={'photo':'图文文案','poster':'海报文案','video':'视频文案'}
            for form,content in out.get('copies',{}).items():
                if form in names:z.writestr(p+'/'+names[form]+'.txt','\n\n'.join(content[k] for k in ('title','body','tags')))
            if out.get('voice_script'):
                script_name = '分镜文案.txt' if out.get('local_cut') else '口播稿.txt'
                z.writestr(p+'/'+script_name,out['voice_script'])
            slots=[('组图_'+str(i+1)+'.png',u) for i,u in enumerate(out.get('images',[])) if u]
            audio_name = '视频音轨.wav' if out.get('local_cut') or out.get('original_audio') else '口播配音.wav'
            if out.get('video') and out.get('video_duration'):
                add_handoff(z,p,j,audio_name)
            for k,name in [('poster','宣传海报.png'),('cover','视频封面.png'),('audio',audio_name),('subtitles','字幕文件.srt'),('video','视频成片.mp4')]:
                if out.get(k):slots.append((name,out[k]))
            for name,u in slots:
                m=re.fullmatch(r'/generated/([0-9a-f]{32})/([a-zA-Z0-9_]+\.(?:png|mp4|wav|srt))',u)
                if not m:raise ModelError('成品文件路径无效')
                f=STORE/m[1]/m[2]
                if not f.is_file():raise ModelError('成品文件不存在')
                z.write(f,p+'/'+name)
            mode = '本地素材与模板排版' if out.get('local_materials') else '模型辅助制作'
            z.writestr(p+'/素材核对说明.txt',mode+'，发布前请核对商品、价格、活动时间、画面、声音及授权。\n'+out.get('caption_note',''))
    return buffer.getvalue()
class Handler(BaseHTTPRequestHandler):
    timeout=90
    owner=None
    reserve=None
    def handle(self):
        try:
            super().handle()
        except (ConnectionError,TimeoutError):
            self.close_connection=True
    def end_headers(self):
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('X-Frame-Options','DENY')
        self.send_header('X-Content-Type-Options','nosniff')
        if self.owner:self.send_header('Cache-Control','private, no-store')
        super().end_headers()
    def send_page(self,body,mime='text/html; charset=utf-8'):
        self.send_response(200)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(body)))
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        self.wfile.write(body)
    def send_latest_demo(self, path, workspace_owner=None, extra_head=b''):
        try:
            body = runtime.read_demo(runtime.LATEST_DEMO_DIR / runtime.LATEST_DEMO_PAGES[path]).encode('utf8')
        except FileNotFoundError:
            return self.send_error(404, 'Latest Demo files are unavailable in this installation')
        if workspace_owner is not None:
            meta = f'<meta name="merchant-workspace" content="{escape(workspace_owner)}">\n'
            body = body.replace(b'</head>', meta.encode('utf-8') + extra_head + b'</head>', 1)
        return self.send_page(body)
    def allowed(self,path):
        phone=getattr(self.server,'phone',None)
        host=self.headers.get('Host','')
        expected='%s:%d'%self.server.server_address
        if host!=expected and (phone or host!=f'localhost:{self.server.server_port}'):
            self.json({'error':'访问地址不正确'},403)
            return False
        if self.command=='POST':
            origin=self.headers.get('Origin')
            if (phone or path in ('/api/phone','/api/stop','/api/cm-clip') or origin) and origin!='http://'+host:
                self.json({'error':'请从当前页面操作'},403)
                return False
        if not phone:return True
        if path=='/api/pair' and self.command=='POST':
            try:
                size=int(self.headers.get('Content-Length','0'))
                if not 0<size<=512:raise ValueError('连接码格式错误')
                jar=phone.pair(self.payload().get('code'),self.headers.get('Cookie'))
                self.send_response(200)
                for cookie in jar:self.send_header('Set-Cookie',cookie)
                self.send_header('Content-Type','application/json')
                self.send_header('Cache-Control','no-store')
                self.end_headers()
                self.wfile.write(b'{"ok":true}')
            except (ModelError,ValueError) as e:self.json({'error':str(e)},400)
            return False
        self.owner=phone.authorize(self.headers.get('Cookie'))
        if not self.owner:
            if self.command=='GET' and path in ('/','/index.html'):
                self.send_page((ROOT/'phone.html').read_bytes())
            else:self.json({'error':'连接已失效，请在电脑上重新开启手机连接，再扫码进入。'},401)
            return False
        if self.command=='POST' and path not in ('/api/local-cut','/api/local-materials') and not re.fullmatch(r'/api/jobs/[0-9a-f]{32}/(copy|retry|cancel)',path):
            self.json({'error':'手机连接仅支持本地制作'},403)
            return False
        return True
    def owned(self,job_id):
        j=JOBS.get(job_id)
        if getattr(self,'shared_video',False) and j and not j.get('shared_video'):
            return None
        return j if j and j.get('owner')==self.owner else None
    def log_message(self,fmt,*args):
        # Never print request bodies or API keys.
        if hasattr(self.server,'phone'):return
        print(fmt%args,flush=True)
    def json(self,data,code=200):
        b=json.dumps(data,ensure_ascii=False).encode();self.send_response(code);self.send_header('Content-Type','application/json; charset=utf-8');self.send_header('Content-Length',str(len(b)));self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(b)
    def payload(self):
        n=int(self.headers.get('Content-Length','0'))
        if n<1 or n>LIMIT:raise ModelError('请求大小不符合限制')
        try:
            value = json.loads(self.rfile.read(n))
            if not isinstance(value, dict):
                raise ModelError('请求应为 JSON 对象')
            return value
        except ValueError:raise ModelError('请求JSON格式错误')
    def do_GET(self):
        path=urlsplit(self.path).path
        if not self.allowed(path):return
        if path=='/api/capabilities':
            data=cap()
            data['phone_access']='paired' if self.owner else 'desktop'
            if self.owner:data['models']={k:False for k in data['models']}
            else:
                data['readiness']=BRIDGE.readiness()
                if cm_provider():
                    data['cm_clip']={'available':True,'configured':BRIDGE.ready('video'),
                                     'model':BRIDGE.models['video'].get('model','')}
            return self.json(data)
        if path=='/phone.js' and not self.owner:
            return self.send_page((ROOT/'phone.js').read_bytes(),'text/javascript; charset=utf-8')
        if path=='/api/jobs':
            with LOCK:
                jobs=sorted((j for j in JOBS.values() if self.owned(j['id'])),key=lambda x:x['created'],reverse=True)
                query=parse_qs(urlsplit(self.path).query)
                if query.get('view')==['videos']:
                    return self.json(video_history(jobs,query.get('store',[''])[0],query.get('group',['all'])[0],query.get('page',['1'])[0]))
                return self.json({'jobs':[snapshot(j) for j in jobs[:100]]})
        if path=='/api/bundle':
            try:
                ids=parse_qs(urlsplit(self.path).query).get('jobs',[''])[0].split(',')
                b=pack_jobs(ids,self.owner)
                self.send_response(200);self.send_header('Content-Type','application/zip');self.send_header('Content-Disposition','attachment; filename=marketing-materials.zip');self.send_header('Content-Length',str(len(b)));self.end_headers();self.wfile.write(b);return
            except ModelError as e:return self.json({'error':str(e)},400)
        m=re.fullmatch(r'/api/jobs/([0-9a-f]{32})',path)
        if m:
            j=self.owned(m[1]);return self.json(snapshot(j)) if j else self.json({'error':'任务不存在'},404)
        if path in ('/','/index.html'):
            b=HTML.read_bytes()
            if not self.owner:b=b.replace(b'</body>',b'<script src="/phone.js"></script></body>')
            return self.send_page(b)
        if path in runtime.LATEST_DEMO_PAGES:
            return self.send_latest_demo(path)
        m=re.fullmatch(r'/generated/([0-9a-f]{32})/([a-zA-Z0-9_]+\.(?:png|mp4|wav|srt))',path)
        if m:
            f=STORE/m[1]/m[2]
            if not self.owned(m[1]) or not f.is_file():return self.send_error(404)
            mime={'.png':'image/png','.mp4':'video/mp4','.wav':'audio/wav','.srt':'text/plain; charset=utf-8'}[f.suffix]
            total=f.stat().st_size;start=0;end=total-1;code=200
            rng=self.headers.get('Range','')
            if rng and (mt:=re.fullmatch(r'bytes=(\d+)-(\d*)',rng)):
                start=int(mt[1]);end=min(end,int(mt[2])) if mt[2] else end
                if start>end:return self.send_error(416)
                code=206
            self.send_response(code);self.send_header('Content-Type',mime);self.send_header('Accept-Ranges','bytes');self.send_header('Cache-Control','private, no-store');self.send_header('Content-Length',str(end-start+1))
            if code==206:self.send_header('Content-Range',f'bytes {start}-{end}/{total}')
            self.end_headers()
            with f.open('rb') as o:
                o.seek(start);remaining=end-start+1
                while remaining:
                    b=o.read(min(remaining,65536))
                    if not b:break
                    try:self.wfile.write(b)
                    except (BrokenPipeError,ConnectionResetError):break
                    remaining-=len(b)
            return
        self.send_error(404)
    def do_POST(self):
        try:
            path=urlsplit(self.path).path
            if not self.allowed(path):return
            if path=='/api/phone':
                return self.json(self.server.control.update(self.payload()))
            if path=='/api/stop':
                if self.payload().get('confirm')!='stop':
                    return self.json({'error':'请在电脑端确认退出'},400)
                with LOCK:
                    if any(j['status'] in ('running','queued','cancelling') for j in JOBS.values()):
                        return self.json({'error':'有作品正在制作，请等待完成后再关闭'},409)
                    self.server.stopping=True
                self.json({'stopped':True})
                threading.Thread(target=self.server.shutdown,daemon=True).start()
                return
            if path=='/api/cm-i2v':
                if int(self.headers.get('Content-Length','0'))>22*1024*1024:raise ModelError('参考图请求过大')
                if getattr(self.server,'stopping',False):raise ModelError('服务正在退出')
                return self.json(snapshot(create_cm_i2v(self.payload(),self.owner,self.reserve,shared_video=getattr(self,'shared_video',False))),202)
            if path=='/api/cm-clip':
                if self.headers.get_content_type()!='application/json' or int(self.headers.get('Content-Length','0'))>16384:
                    return self.json({'error':'请只提交试片文字描述'},400)
                data=self.payload()
                with LOCK:
                    if getattr(self.server,'stopping',False):raise ModelError('电脑端服务正在退出')
                    return self.json(snapshot(create_cm_clip(data,self.owner,self.reserve,shared_video=getattr(self,'shared_video',False))),202)
            if path in ('/api/jobs', '/api/local-materials', '/api/local-cut'):
                payload=self.payload()
                if path == '/api/local-cut' and payload.get('formats') != ['video']:
                    raise ModelError('本机剪辑仅支持单条视频')
                with LOCK:
                    if getattr(self.server,'stopping',False):raise ModelError('电脑端服务正在退出')
                    j=create_job(payload, local=path!='/api/jobs',owner=self.owner,reserve=self.reserve)
                return self.json(snapshot(j),202)
            if path=='/api/storyboard':return self.json(rewrite_storyboard(self.payload()))
            if path=='/api/intent':return self.json(ai_intent(self.payload()))
            if path=='/api/recommend':
                data=self.payload()
                prompt='你是本地商家经营助手。仅使用输入的门店、运营及作品数据，区分模拟与手动数据，不虚构指标，不声称因果或承诺成交。输出纯JSON，字段title,why,next均为字符串；推荐可以采取的内容创作策略，并说明局限。输入：'+json.dumps(data,ensure_ascii=False)[:18000]
                result=BRIDGE.call('text',{'prompt':prompt})
                if not isinstance(result,dict) or not all(isinstance(result.get(k),str) and result[k].strip() for k in ('title','why','next')):raise ModelError('推荐模型未返回所需结构')
                return self.json({k:result[k][:500] for k in ('title','why','next')})
            if path=='/api/transcribe':
                req=self.payload();mt,b=data_parts(req.get('audio_data_url',''))
                if not mt.startswith('audio/') or len(b)>8*1024*1024:raise ModelError('录音格式或大小不符合限制')
                return self.json({'text':BRIDGE.call('asr',{'audio_data_url':req['audio_data_url']})})
            m=re.fullmatch(r'/api/jobs/([0-9a-f]{32})/copy',path)
            if m:
                payload=self.payload();form=payload.get('form');data=payload.get('copy',{})
                with LOCK:
                    base=self.owned(m[1])
                    if not base or base.get('kind') or base['status']!='completed' or form not in (base['request']['formats'] or ['plain']):raise ModelError('当前素材版本不支持单独修改文案')
                    if not isinstance(data,dict):raise ModelError('文案格式错误')
                    rule=rules_for(base['request']['platform']);v={'title':user_text(data.get('title',''),'标题',rule['title_limit']),'body':user_text(data.get('body',''),'正文',rule['body_limit']),'tags':user_text(data.get('tags',''),'话题',250,False)}
                    j=deepcopy(base);j['id']=uuid.uuid4().hex;j['created']=time.time()
                    j['stage']='已保存新版文案';j['request'].pop('request_id',None)
                    j['output'].setdefault('copies',{})[form]=v
                    j['plan'].setdefault('form_copies',{})[form]=v
                    if len(j['request']['formats']) <= 1:
                        j['output']['copy'] = v
                        j['plan'].update(v)
                    checkpoint(j)
                    JOBS[j['id']]=j
                return self.json(snapshot(j),201)
            m=re.fullmatch(r'/api/jobs/([0-9a-f]{32})/cancel',path)
            if m:
                with LOCK:
                    j=self.owned(m[1])
                    if not j or j['status'] not in ('queued','running','cancelling'):raise ModelError('当前任务不能取消')
                    j['cancel_requested']=True;j['status']='cancelling';j['stage']='停止后续调用（进行中的模型请求可能仍会完成）';checkpoint(j)
                    receipt = snapshot(j)
                return self.json(receipt,202)
            m=re.fullmatch(r'/api/jobs/([0-9a-f]{32})/retry',path)
            if m:
                with LOCK:
                    j=self.owned(m[1])
                    if not j or j['status'] not in ('failed','cancelled'):raise ModelError('仅失败或取消任务可重试')
                    if j.get('kind') in ('cm_clip','cm_i2v') and not cm_can_resume(j):
                        raise ModelError('没有可继续查询的试片，未重复提交，请先核对平台记录')
                    with closing(sqlite3.connect(DB,timeout=30)) as db:
                        row=db.execute('SELECT data FROM job_inputs WHERE id=?',(j['id'],)).fetchone()
                    updated=j.copy()
                    if row:updated['request']=load_input(row[0])
                    elif 'source_images' not in j['request']:raise ModelError('上次制作素材未保留，请重新选择后制作')
                    updated.update(cancel_requested=False,status='queued',error='')
                    with self.reserve(j.get('local',False),resume=cm_can_resume(j)) if self.reserve else nullcontext():
                        checkpoint(updated)
                    j.update(updated)
                    POOL.submit(copy_context().run,run_job,j)
                return self.json(snapshot(j),202)
            return self.json({'error':'接口不存在'},404)
        except (ConnectionError,TimeoutError):self.close_connection=True
        except (ModelError,ValueError,KeyError,TypeError) as e:return self.json({'error':str(e)[:400]},getattr(e,'status',400))
        except Exception:return self.json({'error':'本地服务异常'},500)
def serve(port, open_browser=False):
    import webbrowser
    with ThreadingHTTPServer(('127.0.0.1', port), Handler) as httpd:
        httpd.control=PhoneControl(httpd.server_port, Handler)
        address = f'http://127.0.0.1:{httpd.server_port}/'
        print(f'商家营销助手  {address}\n保持窗口打开，按 Ctrl+C 停止。', flush=True)
        if open_browser:
            webbrowser.open(address)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print('服务已停止。')
        finally:
            httpd.control.update({'action':'stop'})


if __name__=='__main__':
    import sys
    runtime.load_video_env()
    serve(int(os.getenv('PORT','8766')), open_browser='--open' in sys.argv)
