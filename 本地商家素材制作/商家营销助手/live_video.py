"""Single-user Seedance orders for live_chat.py. No trial accounts or auto-resume."""
import json
import os
import re
import sqlite3
from contextlib import closing
from pathlib import Path

import soundtrack
import video_series
import runtime
import video_key

OWNER='local-personal-video'
MODEL='doubao-seedance-2-0-260128'
KEY='MARKETING_VIDEO_KEY'
BUSY=('queued','running','cancelling')
ACTIONS=('info','history','submit','status','resume','download','soundtrack')

# CMRouter /api/pricing (Seedance, no video input) and /api/status.
# Five-second reference tokens, USD per million tokens, CNY per USD.
REFERENCE_RATES={resolution:tokens/5*usd*7.30/1_000_000 for resolution,tokens,usd in (
    ('480p',48038,6.301369863014),('720p',108000,6.301369863014),('1080p',243000,6.986301369863))}


def seedance_references(cfg):
    """Use the Doubao adapter's media array on the original /v1/videos route."""
    request=dict(cfg['request'])
    request.pop('input_reference',None)
    request['metadata']={**request['metadata'],'content':'${reference_image_content}'}
    return {**cfg,'multi_reference_verified':True,'request':request}


def start():
    runtime.load_video_env()
    data=runtime.ROOT/'.personal-video'
    data.mkdir(exist_ok=True)
    runtime.TRIAL_DATA=data
    try:
        import server
    finally:
        del runtime.TRIAL_DATA
    if server.DATA_ROOT!=data:
        raise RuntimeError('视频任务目录与其他服务冲突')
    # Inherit only the video protocol, never the trial DB, owners or job queue.
    config=runtime.ROOT/'trial-data'/'config.json'
    if config.is_file() and not (data/'config.json').exists():
        cfg=json.loads(config.read_text('utf-8-sig')).get('cm_i2v')
        if isinstance(cfg,dict):
            server.SETTINGS['cm_i2v']=cfg
    elif server.CONFIG==runtime.ROOT/'config.example.json':
        # Keep custom protocols intact and only adapt the bundled personal preview.
        server.SETTINGS['cm_i2v']=seedance_references(server.SETTINGS['cm_i2v'])
    return VideoOrders(server)


class VideoOrders:
    def __init__(self,app):
        self.app=app
        self.cfg=dict(app.SETTINGS.get('cm_i2v') or {})
        self.key_file=app.DATA_ROOT/'video-key.dpapi'
        self.managed=bool(os.environ.get(KEY,'').strip())
        self.saved=False
        self.key_error=''
        self.allowed=os.environ.get('TRIAL_ENABLE_AI','1')=='1'
        if not self.managed and self.allowed and os.name=='nt':
            try:
                key=video_key.load(self.key_file)
                if key:
                    os.environ[KEY]=key
                    self.saved=True
            except ValueError as exc:
                self.key_error=str(exc)
        self.enabled=self.allowed and (self.managed or self.saved)
        self.update()

    def update(self):
        self.app.SETTINGS['cm_i2v']={**self.cfg,'enabled':self.enabled}

    def jobs(self):
        return [j for j in self.app.JOBS.values() if j.get('owner')==OWNER and j.get('kind') in ('cm_i2v','cm_clip')]

    def info(self):
        a=self.app
        cfg=a.SETTINGS['cm_i2v']
        spec=a.i2v_spec()
        ready=a.has_media_tools()
        photos=bool(ready and spec['available'] and cfg.get('model')==MODEL)
        text=bool(self.enabled and ready and a.cm_provider() and a.BRIDGE.ready('video'))
        why=('视频服务已由本机配置停用' if not self.allowed else ('视频服务暂不可用，请联系管理员。' if self.key_error else '') or
             ('缺少 FFmpeg 或 ffprobe' if not ready else '视频服务暂不可用，请联系管理员。' if not self.enabled
             else '' if photos else spec['reason'] if not spec['available'] else '请检查模型名称'))
        return dict(configured=self.enabled,rates=REFERENCE_RATES,
                    text=text,photos=photos,reason=why,model=MODEL,
                    max_images=3 if a.cm_i2v.multi(cfg) else 1,
                    resolution=cfg.get('resolution','720p'),rate=spec.get('price_per_second'),
                    jobs=[self.summary(j) for j in sorted(self.jobs(),key=lambda j:-j['created'])[:20]])

    def summary(self,j):
        snap=self.app.snapshot(j)
        r=j['request']
        return {**{k:snap[k] for k in ('request_id','status','stage','progress','can_resume','error','project','completed_parts')},
                'subject':r.get('facts',{}).get('subject','文字视频'),'seconds':r['duration'],
                'sound_notice':j.get('output',{}).get('sound_notice',''),
                'has_soundtrack':j.get('output',{}).get('has_soundtrack',False),
                'ratio':r['ratio'],'created':j['created'],'has_video':bool(j.get('output',{}).get('model_generated'))}

    def dispatch(self,action,data):
        if not isinstance(data,dict):
            raise ValueError('请求格式错误')
        try:
            if action=='soundtrack':
                if not self.allowed:raise ValueError('声音服务已停用')
                return soundtrack.action(self.app,OWNER,data)
            with self.app.LOCK:
                return self.handle(action,data)
        except self.app.ModelError as e:
            raise ValueError(str(e)[:190]) from None

    def handle(self,action,data):
        a=self.app
        if action=='info':
            return self.info()
        jobs=self.jobs()
        if action=='history':
            result=a.video_history(sorted(jobs,key=lambda j:-j['created']),str(data.get('store','')),
                                   data.get('group','all'),str(data.get('page',1)))
            for row in result['jobs']:
                # Media is accessed exclusively through the authenticated download action.
                out=row['output']
                row['has_video']=bool(out.get('model_generated'))
                row['has_soundtrack']=row['has_video'] and a.file(row,'soundtrack.mp4').is_file()
                row['output']={k:out[k] for k in ('video_duration','review_flags','sound_plan','sound_notice','native_audio','mix_audio') if k in out}
                if row.get('client_store')=='personal':
                    row['client_store']=''
            result['matched']=any(j['request']['request_id']==data.get('pending') for j in jobs)
            return result
        busy=any(j['status'] in BUSY for j in jobs)
        token=data.get('request_id')
        if not isinstance(token,str) or not re.fullmatch(r'live_[a-f0-9-]{32,36}',token):
            raise ValueError('任务编号无效')
        job=next((j for j in jobs if j['request']['request_id']==token),None)
        if action=='submit':
            if data.get('confirm_cost') is not True:
                raise ValueError('请确认本次计费')
            if job:return self.summary(job)
            if busy:raise ValueError('已有视频正在生成，请先查看该任务')
            project=video_series.project(data)
            duration,ratio,refs=data.get('duration'),data.get('ratio'),data.get('refs')
            if type(duration)!=int or not 4<=duration<=(90 if project else 15) or ratio not in ('16:9','9:16','1:1','3:4'):
                raise ValueError('请核对 4–15 秒时长和画幅')
            if not isinstance(refs,list) or len(refs)>3:raise ValueError('最多 3 张参考图')
            cap=self.info()
            if not cap['configured']:raise ValueError(cap['reason'])
            prompt=a.user_text(data.get('prompt'),'提示词',4096)
            audio=soundtrack.native(data.get('audio'),duration)
            sound=soundtrack.requested(audio) if audio else data.get('sound',False)
            if type(sound)!=bool:raise ValueError('声音选项无效')
            if sound and not audio:
                prompt+='\n仅生成与画面动作同步的自然现场环境声和动作音效，不要音乐、说话、配音或旁白。'
            store=data.get('client_store','personal')
            if not isinstance(store,str) or not re.fullmatch(r'personal|[0-9]{1,20}',store):
                raise ValueError('门店编号无效')
            common=dict(request_id=token,prompt=prompt,confirm_cost=True)
            if refs:
                if not cap['photos']:raise ValueError(cap['reason'])
                if len(refs)>cap['max_images']:raise ValueError('当前接口仅核实了单张参考图，未拆单')
                payload=dict(common,image=refs if len(refs)>1 else refs[0],subject=data.get('subject'),
                             duration=duration,ratio=ratio,client_store=store,shot_title='完整视频')
                job=a.create_cm_i2v(payload,owner=OWNER,sound=sound,audio=audio,project=project)
            else:
                if not cap['text']:raise ValueError('文字视频尚未配置')
                if ratio not in ('16:9','9:16'):raise ValueError('文字视频支持横屏和竖屏')
                job=a.create_cm_clip(common,owner=OWNER,duration=duration,ratio=ratio,sound=sound,audio=audio,project=project,
                                     client_store=store,subject=a.user_text(data.get('subject') or '文字视频','主题',80))
            return self.summary(job)
        if job is None:raise ValueError('没有找到本机回执，请查看任务记录，不要重复提交。')
        if action=='download':
            if job['status']!='completed' or not job['output'].get('model_generated'):
                raise ValueError('视频暂不可用')
            if data.get('version')=='soundtrack':
                version=a.file(job,'soundtrack.mp4')
                if not version.is_file():raise ValueError('暂无有声版')
                return version
            return a.file(job,'video.mp4')
        if action=='resume':
            if busy or not self.enabled or not a.cm_can_resume(job):
                raise ValueError('当前无法续查，请核对原任务')
            # A continued series polls its existing ticket before any remaining approved segments.
            with closing(sqlite3.connect(a.DB)) as db:
                row=db.execute('SELECT data FROM job_inputs WHERE id=?',(job['id'],)).fetchone()
            if not row:raise ValueError('缺少原任务记录')
            updated=dict(job,request=a.load_input(row[0]),cancel_requested=False,status='queued',error='',stage='续查原任务')
            a.checkpoint(updated)
            job.update(updated)
            a.POOL.submit(a.run_job,job)
        return self.summary(job)

