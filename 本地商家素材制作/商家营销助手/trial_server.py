"""Invitation-only merchant pilot. One process per data directory."""
import argparse
from contextvars import ContextVar
from contextlib import nullcontext
import getpass
from http.cookies import SimpleCookie, CookieError
from http.server import ThreadingHTTPServer
import ipaddress
import json
import os
from pathlib import Path
import re
import shutil
import signal
import sqlite3
import sys
import threading
import time
from urllib.parse import urlsplit
import webbrowser

import runtime
from trial_store import TrialStore, TrialError, SESSION_TTL, MAX_WORKSPACE_BYTES, MAX_EDITOR_BYTES, has_ai_quota

actor = ContextVar('trial_account', default=None)
MIB = 1024 ** 2
UI = {'/trial.js': 'text/javascript', '/trial.css': 'text/css',
      '/online-materials.js': 'text/javascript', '/online-pcm.js': 'text/javascript'}
AI_ROUTES = {'/api/jobs','/api/intent','/api/transcribe','/api/storyboard','/api/recommend','/api/cm-clip','/api/cm-i2v'}
OPEN_ACTIONS = {'/api/trial/bootstrap','/api/trial/login','/api/trial/register'}


def account_store(data):
    return TrialStore(data / 'accounts.sqlite3')


def validate_origin(public):
    if not public:
        return ''
    u = urlsplit(public)
    if (os.getenv('MERCHANT_HTTP_WORKSPACE') == '1' and u.scheme == 'http'
            and public == 'http://' + os.getenv('TRIAL_DOMAIN', '')
            and re.fullmatch(r'[a-z0-9.-]+:3007', u.netloc)):
        return public
    if (u.scheme != 'https' or u.path not in ('','/') or u.username is not None
            or not re.fullmatch(r'[a-z0-9.-]+(:[0-9]{1,5})?',u.netloc)
            or u.query or u.fragment):
        raise TrialError('外部地址应为完整 HTTPS 域名，不带路径')
    return 'https://' + u.netloc


class PilotHTTP(ThreadingHTTPServer):
    # Bound workers protect the pilot machine when multiple clients upload.
    request_queue_size = 24
    daemon_threads = False
    def __init__(self,addr,handler):
        self.slots=threading.BoundedSemaphore(16)
        self.bulk=threading.BoundedSemaphore(2)
        self.remix=threading.BoundedSemaphore(2)
        self.consultations=threading.BoundedSemaphore(2)
        self.transcodes=threading.BoundedSemaphore(1)
        self.materials=threading.BoundedSemaphore(3)
        self.first_run=threading.Lock()
        super().__init__(addr,handler)

    def process_request(self,request,client_address):
        self.slots.acquire()
        try:
            super().process_request(request,client_address)
        except Exception:
            self.slots.release()
            raise

    def process_request_thread(self,request,client_address):
        try:
            super().process_request_thread(request,client_address)
        finally:
            self.slots.release()

    def handle_error(self,request,client_address):
        print('请求处理异常',type(sys.exc_info()[1]).__name__,file=sys.stderr,flush=True)

    def service_actions(self):
        marker=self.app.DATA_ROOT/'.stop'
        if marker.exists() and not getattr(self,'stopping',False):
            self.stopping=True
            self.app.cm_i2v.STOP.set()
            marker.unlink(missing_ok=True)
            threading.Thread(target=self.shutdown,daemon=True).start()


def pilot_handler(app,db,public,ai_enabled):
    # Deny AI by default even when unrelated model credentials are installed.
    if not ai_enabled:
        app.BRIDGE.models={}
    else:
        if os.getenv('TRIAL_IMAGE_PROVIDER')=='workbench':
            import workbench_images
            workbench_images.install_trial_edit(app.BRIDGE)
        elif os.getenv('TRIAL_IMAGE_PROVIDER')=='openai':
            app.BRIDGE.models['image_edit']={
                'adapter':'images','url':'https://api.openai.com/v1/images/edits',
                'model':'gpt-image-1.5','api_key_env':'OPENAI_API_KEY','mode':'multipart',
                'request':{'model':'${model}','prompt':'${prompt}','size':'${size}',
                           'quality':'high','input_fidelity':'high','n':1,'output_format':'png'},
                'files':{'image':'${reference_data_url}'},'response_path':'data.0.b64_json','timeout':180}
        model=os.getenv('MERCHANT_CONSULTATION_MODEL','').strip()
        if model and isinstance(app.BRIDGE.models.get('text'),dict):
            app.BRIDGE.models['text']={**app.BRIDGE.models['text'],'model':model}
    # Keep the quota hook and the original video/image configuration. LAN installs
    # its own adapter after build_service, so resolve that one at request time.
    hosted_chat=None
    if public and ai_enabled and os.getenv('DEEPSEEK_API_KEY','').strip():
        from lan_codex import LanCodex
        hosted_chat=LanCodex(app.BRIDGE,owner=actor.get,deepseek_only=True)

    def meter(kind):
        if not ai_enabled or not actor.get():
            raise app.ModelError('本次试用未开启外部模型')
        try:
            db.consume(actor.get(),'ai')
        except TrialError as error:
            raise app.ModelError(str(error)) from None
    app.BRIDGE.before_request=meter
    display = None
    if public.startswith('http://'):
        from web_speed import fast_pages, screen
        fast_pages.prepare(runtime)
        display = screen.Display(app, db, runtime, fast_pages)
    class Handler(app.Handler):
        workspace_display=display
        server_version='MerchantPilot'
        sys_version=''
        cookie_name='merchant_http_3007' if display else ('__Host-merchant_session' if public else 'merchant_pilot')
        lan_guest=False
        cookie_header=None
        def log_message(self,fmt,*args):
            return

        def handle(self):
            token=actor.set(None)
            try:
                super().handle()
            finally:
                actor.reset(token)

        def end_headers(self):
            if self.cookie_header:
                self.send_header('Set-Cookie', self.cookie_header)
            self.send_header('Content-Security-Policy',
                "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; "
                "img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; "
                "connect-src 'self' data: blob:; worker-src 'self' blob:; frame-ancestors 'none'; "
                "frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'self'")
            self.send_header('Cross-Origin-Resource-Policy','same-origin')
            super().end_headers()

        def log_request(self,code='-',size='-'):
            if str(code).startswith('5'):
                print('服务异常',code, time.strftime('%Y-%m-%d %H:%M:%S'),flush=True)

        def session_cookie(self,token):
            self.cookie_header=(self.cookie_name+'='+token+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+
                                str(SESSION_TTL if token else 0)+('; Secure' if public.startswith('https://') else ''))

        def json_body(self,limit):
            length=int(self.headers.get('Content-Length','0'))
            if length<=0 or length>limit:
                raise TrialError('请求过大或为空，请减少素材后重试',413)
            payload=json.loads(self.rfile.read(length))
            if not isinstance(payload,dict):
                raise TrialError('提交内容应为 JSON 对象')
            return payload

        def check_origin(self):
            expected=public or 'http://127.0.0.1:%d'%self.server.server_port
            if self.lan_guest:
                expected='http://%s:%d'%self.server.server_address
            if self.headers.get('Host','').lower()!=urlsplit(expected).netloc:
                raise TrialError('访问地址不正确',403)
            if self.command=='POST':
                if self.headers.get('Origin')!=expected:
                    raise TrialError('请从本应用重新进入',403)
                if (self.headers.get('Transfer-Encoding') or len(self.headers.get_all('Content-Length',[]))!=1):
                    raise TrialError('需要明确的请求长度',400)
                binary_video=display and self.path=='/api/trial/sync/video'
                expected_type='application/octet-stream' if binary_video else 'application/json'
                if self.headers.get_content_type()!=expected_type:
                    if binary_video:raise TrialError('请提交视频文件',415)
                    raise TrialError('仅接受 JSON 请求',415)
            if public and self.headers.get('X-Forwarded-Proto')!=urlsplit(public).scheme:
                raise TrialError('网关协议不匹配',403)

        def allowed(self,path):
            try:
                self.check_origin()
                return self.route(path)
            except TrialError as exc:
                self.json({'error':str(exc)},exc.status)
            except (ValueError,KeyError,TypeError,RecursionError,CookieError,OverflowError):
                self.json({'error':'请检查提交数据的格式'},400)
            except (BrokenPipeError,ConnectionResetError,ConnectionAbortedError):
                self.close_connection=True
            except (OSError,sqlite3.Error):
                self.json({'error':'暂时无法访问存储，请稍后重试'},503)
            return False

        def route(self,path):
            post=self.command=='POST'
            if not post and path=='/healthz':
                ready=(app.has_media_tools() and app.cap()['font'] and
                       shutil.disk_usage(app.DATA_ROOT).free>256*MIB)
                self.json({'service':'merchant-pilot','ok':bool(ready)},200 if ready else 503)
                return False
            if not post and path=='/privacy':
                self.send_page((runtime.ROOT/'privacy.html').read_bytes())
                return False
            if not post and path in UI:
                self.send_page((runtime.ROOT/path[1:]).read_bytes(),UI[path]+'; charset=utf-8')
                return False
            if post and path in OPEN_ACTIONS:
                self.sign_in(path)
                return False
            jar=SimpleCookie()
            jar.load(self.headers.get('Cookie',''))
            token=jar[self.cookie_name].value if self.cookie_name in jar else ''
            user=db.session(token) if token else None
            if display and display.handle(self,path,post,user):
                return False
            self.shared_video=False
            if display and not user and not self.lan_guest:
                user=display.video_account(path,post)
                if user:
                    self.shared_video=True
                    if post and self.headers.get('X-Trial-User')!=user['id']:
                        raise TrialError('请刷新页面核对共享账号',403)
            index = path in ('/', '/index.html')
            if not user:
                open_editor = (path in runtime.LATEST_DEMO_PAGES and
                               self.headers.get('Sec-Fetch-Mode') == 'navigate')
                if not post and (index or path == '/legacy' or open_editor):
                    self.login_page()
                    return False
                raise TrialError('请重新登录商家账号',401)
            if self.lan_guest and user['role']=='admin':
                raise TrialError('管理员仅可在主机登录',403)
            self.user=user
            self.owner=user['id']
            actor.set(self.owner)
            claimed=self.headers.get('X-Trial-User')
            if claimed is not None and claimed!=self.owner:
                raise TrialError('浏览器已切换账号，请刷新页面',401)
            if not post and path=='/online-materials':
                if not ai_enabled or not user['ai_limit']:
                    raise TrialError('此账号暂未开通在线素材制作',403)
                html=(runtime.ROOT/'online-materials.html').read_text('utf-8')
                meta=f'<meta name="merchant-workspace" content="{self.owner}">'
                self.send_page(html.replace('</head>',meta+'</head>',1).encode())
                return False
            if path.startswith('/api/materials/'):
                self.online_materials(path[15:],post,token,claimed)
                return False
            if not post and (index or path == '/legacy' or path in runtime.LATEST_DEMO_PAGES):
                self.workspace_page(path)
                return False
            if path in ('/api/stop','/api/phone','/api/pair','/phone.js'):
                raise TrialError('试用版不提供此入口',404)
            if path.startswith('/api/trial/'):
                self.account(path[11:],post,token)
                return False
            if path=='/api/editor-transcode':
                self.editor_transcode(post,token,claimed)
                return False
            if path in ('/api/voice-clone','/api/speech-input'):
                self.local_audio(path,post,token,claimed)
                return False
            if path=='/api/consultation':
                self.consultation(post,token,claimed)
                return False
            if path=='/api/video-soundtrack':
                import soundtrack
                if not post or claimed!=self.owner or not ai_enabled or not user['ai_limit']:
                    raise TrialError('请核对配音权限',403)
                try:
                    result=soundtrack.action(app,self.owner,self.json_body(8192))
                except ValueError as exc:
                    raise TrialError(str(exc)) from None
                if isinstance(result,bytes):
                    self.send_response(200)
                    self.send_header('Content-Type','audio/wav')
                    self.send_header('Cache-Control','no-store')
                    self.send_header('Content-Length',str(len(result)))
                    self.end_headers()
                    self.wfile.write(result)
                else:self.json(result)
                return False
            if path=='/api/video-remix':
                self.video_remix(post,token,claimed)
                return False
            if path=='/api/capabilities' and not post:
                caps=app.cap()
                caps['video_copy']=bool(ai_enabled and has_ai_quota(user) and (hosted_chat or app.BRIDGE).ready('text'))
                caps['cm_i2v']=app.i2v_spec() if ai_enabled and user['ai_limit'] else {'available':False,'reason':'当前账号未开通外部 AI'}
                caps['cm_i2v']['can_submit']=bool(caps['cm_i2v']['available'] and has_ai_quota(user))
                caps['cm_i2v']['remaining']=None if user['ai_limit']==-1 else max(0,user['ai_limit']-user['ai_used'])
                if hasattr(app.BRIDGE,'guide'):
                    from live_video import REFERENCE_RATES
                    caps['reference_rates']=REFERENCE_RATES
                caps['phone_access']='trial'
                if not ai_enabled or user['ai_limit']==0:
                    caps['models']={k:False for k in caps['models']}
                elif app.cm_provider() and app.BRIDGE.ready('video'):
                    caps['cm_clip']={'available':True,'configured':True,
                                     'model':app.BRIDGE.models['video']['model']}
                self.json(caps)
                return False
            if post and path in AI_ROUTES:
                if path=='/api/cm-i2v' and claimed!=self.owner:raise TrialError('请刷新页面并核对当前登录账号',401)
                if not ai_enabled or not user['ai_limit']:
                    raise TrialError('此账号暂未开通外部 AI 制作，请使用本地制作',403)
                if path not in ('/api/cm-clip','/api/cm-i2v','/api/jobs') and not has_ai_quota(user):
                    raise TrialError('今日 AI 次数已用完，请使用本地制作',429)
                if (path in ('/api/cm-clip','/api/cm-i2v') and (hosted_chat or hasattr(app.BRIDGE,'guide'))
                        and self.headers.get('X-Director-Order')=='1'):
                    if claimed!=self.owner:raise TrialError('请刷新页面并核对当前登录账号',401)
                    if getattr(self.server,'stopping',False):raise TrialError('服务正在退出',503)
                    photo=path=='/api/cm-i2v'
                    data=self.json_body(62*MIB if photo else 16384)
                    import soundtrack
                    import video_series
                    try:
                        audio=soundtrack.native(data.pop('audio',None),data.get('duration'))
                        project=video_series.project(data)
                        data.pop('project',None)
                    except ValueError as exc:raise TrialError(str(exc)) from None
                    sound=data.pop('sound',False)
                    if audio:sound=soundtrack.requested(audio)
                    if type(sound)!=bool:raise TrialError('声音选项无效')
                    if sound and not audio and isinstance(data.get('prompt'),str) and data['prompt'].strip():
                        data['prompt']+='\n仅保留自然环境与动作音效，不要音乐、人声、旁白。'
                    try:
                        if photo:
                            job=app.create_cm_i2v(data,self.owner,self.reserve,sound=sound,audio=audio,project=project,shared_video=self.shared_video)
                        else:
                            subject=app.user_text(data.pop('subject',None),'商品名称',48)
                            branch=app.user_text(data.pop('client_store',None),'门店编号',50)
                            job=app.create_cm_clip(data,self.owner,self.reserve,duration=data.pop('duration',None),
                                ratio=data.pop('ratio',None),sound=sound,client_store=branch,subject=subject,audio=audio,project=project,shared_video=self.shared_video)
                    except app.ModelError as exc:
                        raise TrialError(str(exc)) from None
                    self.json(app.snapshot(job),202)
                    return False
            return True

        def online_materials(self,action,post,token,claimed):
            import online_materials as online
            if not ai_enabled or not self.user['ai_limit']:
                raise TrialError('此账号暂未开通在线素材制作',403)
            service=self.server.online
            if not post:
                if action=='capabilities':
                    return self.json(service.caps())
                raise TrialError('没有此接口',404)
            if claimed!=self.owner:
                raise TrialError('请刷新页面并核对当前登录账号',401)
            if action in ('edit','video-copy') and not has_ai_quota(self.user):
                raise TrialError('今日 AI 次数已用完，请使用基础优化',429)
            limits={'select-photos': 4*MIB, 'vision': 22*MIB, 'video-plan': 22*MIB, 'edit': 67*MIB, 'batch/submit': 67*MIB,
                    'transcribe': 34*MIB, 'live/append': 110_000, 'handoff': 40*MIB}
            payload=self.json_body(limits.get(action,20_000))
            if self.shared_video and action=='edit' and payload.get('purpose')!='video_reference':
                raise TrialError('仅支持视频参考图优化',403)
            if not self.server.materials.acquire(blocking=False):
                raise TrialError('在线素材服务繁忙，请稍后重试',503)
            try:
                if action=='video-copy':
                    result=online.video_copy(payload,hosted_chat or app.BRIDGE)
                elif action.startswith('batch/'):
                    result=service.batch(self.owner,action[6:],payload)
                elif action.startswith('live/'):
                    result=service.live_request(self.owner,action[5:],payload)
                elif action in ('catalog/official','catalog/image'):
                    result=service.catalog(action.split('/')[1])
                elif action=='handoff':
                    result=online.handoff(payload)
                else:
                    result=service.generate(action,payload)
                if action=='edit' and payload.get('purpose')=='video_reference' and isinstance(result,tuple):
                    import uuid
                    title=str(payload.get('store',''))+' · '+(payload.get('requirements') or payload.get('visual') or '商品精修')
                    db.history_save(self.owner,'photo',uuid.uuid4().hex,title,result[0],branch=payload.get('branchId'))
                user=display.video_account('/api/materials/'+action,True) if self.shared_video else db.session(token)
                if not user or user['id']!=self.owner:
                    raise TrialError('账号状态已变化，请刷新页面' if self.shared_video else '登录状态已变化，请重新登录',401)
                if isinstance(result,tuple):
                    return self.send_page(*result)
                return self.json(result)
            except online.models.UpstreamHTTPError as exc:
                response={'error':str(exc)}
                if exc.retry_after is not None:
                    response['retry_after']=exc.retry_after
                return self.json(response,exc.status if exc.status in (404,410,429) else 502)
            except app.ModelError as exc:
                raise TrialError(str(exc),502) from None
            except ValueError as exc:
                raise TrialError(str(exc),400) from None
            finally:
                self.server.materials.release()

        def editor_transcode(self,post,token,claimed):
            import editor_media
            if not post:
                return self.json({'available':app.has_media_tools(),'max_bytes':editor_media.MAX_VIDEO})
            if claimed!=self.owner:
                raise TrialError('请刷新页面并核对当前登录账号',401)
            if not self.server.transcodes.acquire(blocking=False):
                raise TrialError('转码服务繁忙，请稍后重试',503)
            try:
                if shutil.disk_usage(app.DATA_ROOT).free<384*MIB:
                    raise TrialError('服务器存储空间不足，请稍后重试',503)
                payload=self.json_body(editor_media.MAX_BODY)
                encoded=editor_media.decode(payload)
                db.consume(self.owner,'local')
                result=editor_media.transcode(encoded)
                user=db.session(token)
                if not user or user['id']!=self.owner:
                    raise TrialError('登录状态已变化，请重新登录',401)
                return self.send_page(result,'video/mp4')
            finally:
                self.server.transcodes.release()

        def consultation(self,post,token,claimed):
            import consultation
            import deepseek_text as ds
            bridge=hosted_chat or app.BRIDGE
            reason=''
            if not ai_enabled or not self.user['ai_limit']:
                reason='此账号暂未启用在线对话理解。'
            elif not has_ai_quota(self.user):
                reason='今天的在线 AI 额度已用完。'
            elif not bridge.ready('text'):
                reason='服务端还未配置可用的文本模型。'
            if not post:
                return self.json({'available':not reason,'reason':reason})
            if claimed!=self.owner:
                raise TrialError('请刷新页面并核对当前登录账号',401)
            if reason:
                raise TrialError(reason,403)
            guided=hasattr(bridge,'guide')
            payload=self.json_body(4*MIB if guided else consultation.MAX_BODY)
            if not self.server.consultations.acquire(timeout=10):
                raise TrialError('在线助手正忙，请稍后再试',503)
            try:
                if guided and payload.get('director') is True:
                    self.send_response(200)
                    self.send_header('Content-Type','application/x-ndjson; charset=utf-8')
                    self.send_header('Connection','close')
                    self.close_connection=True
                    self.end_headers()
                    def emit(**packet):
                        self.wfile.write((json.dumps(packet,ensure_ascii=False)+'\n').encode())
                        self.wfile.flush()
                    try:
                        result=bridge.guide(payload,lambda text:emit(preview=text))
                        user=db.session(token)
                        if not user or user['id']!=self.owner:
                            return emit(error='登录状态已变化，请重新登录')
                        return emit(result=result)
                    except (BrokenPipeError,ConnectionResetError,ConnectionAbortedError):
                        return
                    except ds.TextError as exc:
                        return emit(error=str(exc))
                    except Exception:
                        return emit(error='这次没收到完整建议，已保留原方案，请重试。')
                if guided and payload.get('homeAdvice') is True:
                    try:
                        result=bridge.guide(payload,None,home=True)
                    except RuntimeError:
                        raise TrialError('本店建议暂不可用，请重试',502) from None
                else:
                    result=consultation.interpret(bridge,payload)
            except app.ModelError as exc:
                if getattr(exc,'status',None)==429:
                    raise TrialError('在线理解受限，请检查额度或稍后重试。',429) from None
                raise TrialError('在线助手暂时不可用',502) from None
            except ValueError as exc:
                raise TrialError(str(exc),400) from None
            finally:
                self.server.consultations.release()
            user=db.session(token)
            if not user or user['id']!=self.owner:
                raise TrialError('登录状态已变化，请重新登录',401)
            return self.json(result)

        def local_audio(self,path,post,token,claimed):
            if path=='/api/speech-input':
                import speech_input as processor
                unavailable=processor.SpeechUnavailable
            else:
                import voice_clone as processor
                unavailable=processor.VoiceUnavailable
            if not post:
                return self.json(processor.capability())
            if claimed!=self.owner:
                raise TrialError('请刷新页面并核对当前登录账号',401)
            payload=self.json_body(processor.MAX_BODY)
            try:
                result=processor.render(payload)
            except unavailable as exc:
                raise TrialError(str(exc),503) from None
            except ValueError as exc:
                raise TrialError(str(exc)) from None
            user=db.session(token)
            if not user or user['id']!=self.owner:
                raise TrialError('登录状态已变化，请重新登录',401)
            if path=='/api/speech-input':
                return self.json(result)
            return self.send_page(result,'audio/wav')

        def video_remix(self,post,token,claimed):
            # The trial launcher activates the bundled media dependencies first.
            import video_remix
            cfg=app.BRIDGE.models.get('video_remix')
            caps=video_remix.capability(cfg,ai_enabled,self.user)
            if not post:
                return self.json(caps)
            if claimed!=self.owner:
                raise TrialError('请刷新页面并核对当前登录账号',401)
            if not caps['available']:
                exhausted=self.user['ai_limit'] and not has_ai_quota(self.user)
                raise TrialError(caps['reason'],429 if exhausted else 403)
            if not self.server.remix.acquire(blocking=False):
                raise TrialError('视频处理人数较多，请稍后重试',503)
            try:
                if shutil.disk_usage(app.DATA_ROOT).free<384*MIB:
                    raise TrialError('存储空间不足，请联系管理员',503)
                def check_session():
                    user=db.session(token)
                    if not user or user['id']!=self.owner:
                        raise TrialError('登录状态已变化，请重新登录',401)
                def charge(request_id):
                    check_session()
                    db.consume(self.owner,'ai',remix_id=request_id)
                result=video_remix.render(cfg,self.json_body(video_remix.MAX_BODY),charge)
                check_session()
                self.send_page(result,'video/mp4')
            finally:
                self.server.remix.release()

        def login_page(self):
            html=(runtime.ROOT/'trial.html').read_text(encoding='utf-8')
            setup=not public and not self.lan_guest and not db.has_admin()
            if self.lan_guest:
                html=html.replace('试用版</small>','局域网共享</small>').replace('<form method="post" id="tr-auth"', '<p style="font-size:13px;color:#75551a">仅限可信内网，连接未加密。请使用专用密码，勿上传敏感素材。</p><form method="post" id="tr-auth"')
            tag='<script>window.TRIAL_SETUP='+json.dumps(setup)+'</script>'
            self.send_page(html.replace('</head>',tag+'</head>',1).encode())

        def send_page(self,body,mime='text/html; charset=utf-8'):
            if display and mime.startswith('text/html') and b'const generatedWorks=(()=>{' in body:
                sent,body=fast_pages.page(self,body,mime)
                if sent:return
            return super().send_page(body,mime)

        def workspace_page(self, path):
            import deepseek_text as ds
            latest = all((runtime.LATEST_DEMO_DIR / name).is_file()
                         for name in set(runtime.LATEST_DEMO_PAGES.values()))
            encoded = json.dumps(dict(self.user, latest_demo=latest, deepseek_text=bool(hosted_chat or (ds.enabled() and hasattr(app.BRIDGE,'guide'))),
                                      hosted_deepseek=bool(hosted_chat and self.user['ai_limit']),
                                      lan_codex=bool(self.user['ai_limit'] and (getattr(app.BRIDGE,'executable',None) or (ds.enabled() and hasattr(app.BRIDGE,'guide')))),
                                      online_materials=bool(ai_enabled and self.user['ai_limit'])),
                                 ensure_ascii=True).replace('<', '\\u003c')
            account = ('<link rel="stylesheet" href="/trial.css"><script>window.TRIAL_USER=' +
                       encoded + '</script><script src="/trial.js"></script>').encode()
            if latest and path in ('/', '/index.html', '/latest'):
                phone = (self.headers.get('Sec-CH-UA-Mobile') == '?1' or
                         re.search(r'Android|iPhone|iPod|Mobile', self.headers.get('User-Agent', ''), re.I))
                path = '/latest/mobile' if phone else '/latest/desktop'
            if path in runtime.LATEST_DEMO_PAGES:
                return self.send_latest_demo(path, self.owner, account)
            # Existing installations may contain only the original trial app.
            html = app.HTML.read_bytes()
            self.send_page(html.replace(b'</head>', account + b'</head>', 1))

        def sign_in(self,path):
            payload=self.json_body(8192)
            ip=self.client_address[0]
            if public:
                ip=str(ipaddress.ip_address(self.headers.get('X-Real-IP',ip)))
            name=payload.get('username')
            password=payload.get('password')
            if path.endswith('/bootstrap'):
                if public or self.lan_guest:
                    raise TrialError('仅可在服务器本机初始化管理员',403)
                with self.server.first_run:
                    if db.has_admin():
                        raise TrialError('已经创建过管理员，请刷新后登录',409)
                    db.create_admin(name,password)
            if path.endswith('/register'):
                if payload.get('accept_terms') is not True:
                    raise TrialError('请先阅读并同意试用服务及隐私说明')
                token,user=db.register(name,password,payload.get('invite'),ip,policy='pilot-privacy-v1')
            else:
                token,user=db.login(name,password,ip)
            if self.lan_guest and user['role']=='admin':
                db.logout(token)
                raise TrialError('管理员仅可在主机登录',403)
            self.session_cookie(token)
            self.json({'user':user})

        def account(self,action,post,token):
            uid=self.owner
            if action in ('history','save-chat') and post:
                if self.headers.get('X-Trial-User')!=uid:
                    raise TrialError('请核对登录账号',401)
                body=self.json_body(16*MIB if action=='save-chat' else 8192)
                item=body.get('item','')
                if not isinstance(item,str):
                    raise TrialError('记录编号错误')
                if action=='save-chat':
                    chat=body.get('chat')
                    refs=body.get('refs')
                    if not isinstance(chat,dict) or not isinstance(chat.get('messages'),list) or (refs is not None and not isinstance(refs,list)):
                        raise TrialError('记录格式错误')
                    db.history_save(uid,'chat',item,str(body.get('title','')),json.dumps(chat,ensure_ascii=False).encode(),None if refs is None else json.dumps(refs).encode(),branch=body.get('branch'))
                    return self.json({'ok':True})
                kind=body.get('kind')
                if kind not in ('photo','chat'):
                    raise TrialError('记录类型错误')
                result=db.history(uid,kind,item)
                if not item:
                    return self.json({'rows':result})
                raw,refs=result
                if kind=='photo':
                    return self.send_page(raw,'image/jpeg' if raw.startswith(b'\xff\xd8') else 'image/png')
                return self.json({'chat':json.loads(raw),'refs':json.loads(refs or b'[]')})
            if action in ('editor-meta','editor-workspace','editor-delete'):
                if self.headers.get('X-Trial-User')!=uid:
                    raise TrialError('请刷新页面并核对当前登录账号',401)
                if action=='editor-meta' and not post:
                    return self.json(db.editor_meta(uid))
                if action=='editor-delete' and post:
                    return self.json(db.delete_editor(uid,self.json_body(8192).get('version')))
                if action=='editor-workspace':
                    if not post:
                        if not self.server.bulk.acquire(timeout=8):
                            raise TrialError('云端备份服务繁忙，请稍后重试',503)
                        try:
                            version,raw=db.editor_bytes(uid)
                            return self.send_page(b'{"version":'+str(version).encode()+b',"data":'+raw+b'}','application/json; charset=utf-8')
                        finally:
                            self.server.bulk.release()
                    if shutil.disk_usage(app.DATA_ROOT).free<384*MIB:
                        raise TrialError('服务器存储空间不足，未覆盖旧备份',503)
                    body=self.json_body(MAX_EDITOR_BYTES+1024)
                    return self.json(db.save_editor(uid,body.get('version'),body.get('data')))
                raise TrialError('没有此接口',404)
            if action=='workspace':
                if not post:
                    if not self.server.bulk.acquire(timeout=8):
                        raise TrialError('同时读取工作区的人数较多，请稍后重试',503)
                    try:
                        version,raw=db.get_workspace_bytes(uid)
                        prefix=b'{"version":'+str(version).encode()+b',"data":'
                        self.send_response(200)
                        self.send_header('Content-Type','application/json; charset=utf-8')
                        self.send_header('Content-Length',str(len(prefix)+len(raw)+1))
                        self.end_headers()
                        self.wfile.write(prefix)
                        self.wfile.write(raw)
                        self.wfile.write(b'}')
                        return
                    finally:self.server.bulk.release()
                data=self.json_body(MAX_WORKSPACE_BYTES+1024)
                snapshot=data.get('data')
                if not isinstance(snapshot,dict) or snapshot.get('ownerId')!=uid:
                    raise TrialError('工作区和当前账号不一致，请刷新页面',409)
                if (snapshot.get('schema')!='media-v1' or not isinstance(snapshot.get('data'),dict)
                        or not isinstance(snapshot.get('media'),list)):
                    raise TrialError('工作区内容不完整，未覆盖原数据')
                saved=db.save_workspace(uid,data.get('version'),snapshot)
                return self.json({'version':saved['version']})
            if not post and action=='me':
                return self.json({'user':self.user})
            if not post and action=='health':
                if self.user['role']!='admin':
                    raise TrialError('仅管理员可以查看运行状态',403)
                with app.LOCK:
                    counts={state:sum(j['status']==state for j in app.JOBS.values())
                            for state in ('queued','running','completed','failed','cancelled')}
                disk=shutil.disk_usage(app.DATA_ROOT)
                return self.json({'disk_free_mib':disk.free//MIB,'disk_total_mib':disk.total//MIB,
                                  'jobs':counts,'ffmpeg':app.has_media_tools(),'font':bool(app.cap()['font']),
                                  'ai_enabled':bool(ai_enabled),'models':{k:bool(v) for k,v in app.cap()['models'].items()},
                                  'global_ai_limit':db.global_ai_limit})
            if not post and action=='users':
                return self.json({'users':db.list_users(uid)})
            if post:
                data=self.json_body(8192)
                if action in ('logout','password'):
                    if action=='logout':db.logout(token)
                    else:db.change_password(uid,data.get('old_password'),data.get('new_password'))
                    self.session_cookie('')
                    return self.json({'ok':True})
                if action=='invite':
                    result=db.invite(uid)
                    if getattr(self.server,'share_url',None):
                        import segno
                        result['link']=self.server.share_url+'#invite='+result['code']
                        result['qr']=segno.make_qr(result['link']).png_data_uri(scale=5)
                    return self.json(result)
                if action=='user':
                    user=db.update_user(uid,data.get('id'),data.get('enabled'),
                                        data.get('local_limit'),data.get('ai_limit'))
                    return self.json({'user':user})
            raise TrialError('没有此接口',404)

        def reserve(self,local,resume=False):
            # Called under the server job lock, after deduplication and validation.
            running=[j for j in app.JOBS.values() if j['status'] in ('queued','running','cancelling')]
            if len(running)>=12 or sum(j['owner']==self.owner for j in running)>=4:
                raise app.ModelError('正在制作的任务较多，请稍后继续')
            if shutil.disk_usage(app.DATA_ROOT).free<256*MIB:
                raise app.ModelError('存储空间不足，请联系管理员')
            if local:
                return db.local_slot(self.owner)
            if not ai_enabled or not self.user['ai_limit']:
                raise TrialError('此账号暂未开通 AI 制作',403)
            if not resume and not has_ai_quota(self.user):
                raise TrialError('今日 AI 次数已用完，请使用本地制作',429)
            return nullcontext()

        def do_POST(self):
            length=self.headers.get('Content-Length','')
            if not re.fullmatch('[0-9]{1,10}',length):
                return self.json({'error':'上传长度无效'},400)
            large=int(length)>2*MIB
            if large and not self.server.bulk.acquire(timeout=8):
                return self.json({'error':'同时上传的人数较多，请稍后重试'},503)
            try:
                super().do_POST()
            finally:
                if large:self.server.bulk.release()
    return Handler


def build_service(data, port=8767, public='', bind='127.0.0.1', ai_enabled=False):
    public=validate_origin(public)
    if bind!='127.0.0.1' and not public:
        raise TrialError('手机远程访问需配置 HTTPS 网关')
    runtime.activate()
    db=account_store(data)
    if public and not db.has_admin():
        raise TrialError('请先在服务器终端运行 init-admin 创建管理员')
    runtime.TRIAL_DATA=data
    try:
        import server as app
    finally:
        del runtime.TRIAL_DATA
    if app.DATA_ROOT!=data or data.resolve()==runtime.ROOT.resolve():
        raise TrialError('请为试用版使用独立数据目录')
    handler=pilot_handler(app,db,public,ai_enabled)
    service=PilotHTTP((bind,port),handler)
    service.app=app
    service.db=db
    if public:
        import lan_screen
        lan_screen.install(service, data, public_origin=public)
    if ai_enabled:
        from online_materials import OnlineMaterials
        service.online=OnlineMaterials(app.BRIDGE,data / 'accounts.sqlite3')
        app.cm_i2v.STOP.clear()
        for job in app.JOBS.values():
            if (job.get('kind')=='cm_i2v' and job.get('cm_ticket') and job.get('polling_wait')
                and len(job['request'].get('project',{}).get('parts',[]))<=1
                    and not job.get('cm_terminal') and job['status'] in ('queued','failed')):
                with sqlite3.connect(app.DB) as connection:
                    row=connection.execute('SELECT data FROM job_inputs WHERE id=?',(job['id'],)).fetchone()
                if row:
                    job['request']=app.load_input(row[0])
                    job.pop('polling_wait',None)
                    app.setstate(job,'queued','自动恢复原任务查询',error='')
                    app.POOL.submit(app.run_cm_i2v,job)
    return service


def exclusive(data):
    # Held until exit. OS locks release even if a process is interrupted.
    handle=(data/'.lock').open('a+b')
    try:
        if os.name=='nt':
            import msvcrt
            handle.seek(0)
            msvcrt.locking(handle.fileno(),msvcrt.LK_NBLCK,1)
        else:
            import fcntl
            fcntl.flock(handle,fcntl.LOCK_EX|fcntl.LOCK_NB)
        return handle
    except OSError:
        handle.close()
        raise TrialError('该数据目录正在使用，请先关闭正在运行的试用服务') from None


def main():
    parser=argparse.ArgumentParser(description='商家营销助手 · 邀请试用')
    parser.add_argument('action',nargs='?',default='serve',
        choices=['serve','init-admin','reset-password','backup','restore','check','stop'])
    parser.add_argument('--data-dir',type=Path,default=runtime.ROOT/'trial-data')
    parser.add_argument('--archive',type=Path)
    parser.add_argument('--bind',choices=['127.0.0.1','0.0.0.0'],default='127.0.0.1')
    parser.add_argument('--port',type=int,default=8767)
    parser.add_argument('--public-origin',default=os.getenv('TRIAL_PUBLIC_ORIGIN',''))
    parser.add_argument('--no-browser',action='store_true')
    args=parser.parse_args()
    data=args.data_dir.absolute()
    if data.is_symlink():
        raise TrialError('请选择独立的数据目录')
    if data==runtime.ROOT.resolve():
        raise TrialError('请为试用版使用独立数据目录')
    if args.action in ('backup','restore') and not args.archive:
        raise TrialError('请指定 --archive 备份文件路径')
    if args.action=='restore':
        from trial_backup import restore
        print('已还原',restore(args.archive.absolute(),data))
        return
    if args.action not in ('serve','init-admin') and not (data/'accounts.sqlite3').is_file():
        raise TrialError('未找到试用版账号库，请确认 --data-dir')
    data.mkdir(parents=True,exist_ok=True,mode=0o700)
    if args.action=='stop':
        try:
            exclusive(data).close()
        except TrialError:
            (data/'.stop').touch()
            for _ in range(60):
                time.sleep(.5)
                try:
                    exclusive(data).close()
                    print('试用服务已停止')
                    return
                except TrialError:
                    continue
            raise TrialError('等待后台任务完成后再操作')
        print('服务未运行')
        return
    address=f'http://127.0.0.1:{args.port}/'
    launch=args.action=='serve' and not args.public_origin and not args.no_browser
    try:
        handle=exclusive(data)
    except TrialError:
        if launch:
            import urllib.request
            opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
            with opener.open(address+'healthz',timeout=3) as r:
                if json.load(r).get('service')=='merchant-pilot':
                    webbrowser.open(address)
                    return
        raise
    with handle:
        if args.action in ('init-admin','reset-password'):
            if not sys.stdin.isatty():
                raise TrialError('请在交互式终端中设置密码')
            db=account_store(data)
            username=input('请输入账号 ').strip()
            password=getpass.getpass('请输入新密码 ')
            if getpass.getpass('请再输入一次 ')!=password:raise TrialError('两次密码不相同')
            (db.create_admin if args.action=='init-admin' else db.reset_password)(username,password)
            print('已保存账号，请启动服务并登录')
        elif args.action=='backup':
            from trial_backup import backup
            print('已备份',backup(data,args.archive.absolute()))
        elif args.action=='check':
            for name in ('accounts.sqlite3','workspace.sqlite3'):
                if not (data/name).is_file():raise TrialError('缺少 '+name)
                with sqlite3.connect(data/name) as con:
                    if con.execute('PRAGMA quick_check').fetchone()[0]!='ok':raise TrialError(name+' 完整性异常')
                con.close()
            print('数据库完整性检查通过')
        else:
            (data/'.stop').unlink(missing_ok=True)
            runtime.load_video_env()
            with build_service(data,args.port,args.public_origin,args.bind,
                               os.getenv('TRIAL_ENABLE_AI')=='1') as httpd:
                print('商家试用版',args.public_origin or address,'（保持服务运行，按 Ctrl+C 停止）',flush=True)
                if os.name!='nt':
                    signal.signal(signal.SIGTERM,lambda *_:threading.Thread(target=httpd.shutdown,daemon=True).start())
                if launch:webbrowser.open(address)
                try:httpd.serve_forever()
                except KeyboardInterrupt:pass
                finally:
                    httpd.stopping=True
                    httpd.app.cm_i2v.STOP.set()
                    httpd.server_close()
                    httpd.app.POOL.shutdown(wait=True)


if __name__=='__main__':
    try:main()
    except (TrialError, ValueError, OSError, sqlite3.Error) as error:
        print('操作未完成',error,file=sys.stderr,flush=True)
        sys.exit(1)
