"""Opt-in 丛茂智算 image-to-video protocol. Never infer undocumented payload fields.

Settings are operator-supplied after checking the provider's actual contract.
No provider request is possible until the whole contract is configured.
"""
import base64
import hashlib
import json
import re
import time
import threading
from urllib.parse import urlsplit
import model_bridge as mb

HOST = 'api-cmrouter.congmaotech.com'
KEY_ENV = 'MARKETING_VIDEO_KEY'
STOP = threading.Event()
class PollingPaused(mb.ModelError): pass
TASK = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]{0,127}')

def windows_key_bytes(value, *, protect):
    """Use the current Windows user profile. Never use machine-wide protection."""
    import ctypes as ct
    from ctypes import wintypes as wt
    class Blob(ct.Structure):
        _fields_ = [('size', wt.DWORD), ('data', ct.c_void_p)]
    buf = ct.create_string_buffer(value)
    src, dst = Blob(len(value), ct.addressof(buf)), Blob()
    crypt = ct.WinDLL('crypt32', use_last_error=True)
    fn = crypt.CryptProtectData if protect else crypt.CryptUnprotectData
    fn.argtypes = [ct.POINTER(Blob), ct.c_void_p, ct.c_void_p, ct.c_void_p,
                   ct.c_void_p, wt.DWORD, ct.POINTER(Blob)]
    if not fn(ct.byref(src), None, None, None, None, 1, ct.byref(dst)):
        raise ValueError('无法处理视频密钥，请以配置时的 Windows 用户运行或重新配置')
    try:
        return ct.string_at(dst.data, dst.size)
    finally:
        ct.memset(dst.data, 0, dst.size)
        ct.windll.kernel32.LocalFree(ct.c_void_p(dst.data))

def save_windows_key(path):
    import getpass
    import sys
    if not sys.stdin.isatty():
        raise ValueError('请使用交互式终端设置密钥')
    value = getpass.getpass('Video API key: ').strip()
    if not re.fullmatch(r'[!-~]{12,512}',value):
        raise ValueError('请检查密钥格式')
    sealed = windows_key_bytes(value.encode('ascii'), protect=True)
    pending = path.with_suffix('.new')
    pending.write_bytes(sealed)
    pending.replace(path)

def provider_url(url):
    try:
        u = urlsplit(url)
        return (u.scheme == 'https' and u.netloc.lower() == HOST and u.username is None
                and bool(u.path) and not u.fragment and not re.search(r'\s', url))
    except (ValueError, AttributeError, TypeError):
        return False

def template_url(value):
    return (isinstance(value,str) and value.count('${job_id}') == 1
            and '${' not in value.replace('${job_id}', '')
            and provider_url(value.replace('${job_id}','task-placeholder')))

def fingerprint(cfg):
    return hashlib.sha256(json.dumps(cfg,sort_keys=True,ensure_ascii=False).encode()).hexdigest()

def problem(cfg):
    if not isinstance(cfg,dict) or cfg.get('enabled') is not True:
        return '图生视频未开通，请检查服务端 cm_i2v 配置'
    if cfg.get('protocol_verified') is not True:
        return '尚未核实供应商图生视频协议'
    if not provider_url(cfg.get('url')) or '${' in cfg['url']:
        return '图生视频请求地址必须是已核实的丛茂智算 HTTPS 接口'
    if not isinstance(cfg.get('model'),str) or not cfg['model'].strip():
        return '缺少图生视频模型名称'
    if type(cfg.get('duration')) is not int or not 3<=cfg['duration']<=15 or cfg.get('ratio') not in ('16:9','9:16','1:1','3:4'):
        return '请配置已核实的试片时长和宽高比'
    if not isinstance(cfg.get('resolution'),str) or not cfg['resolution'].strip():
        return '缺少已核实的分辨率'
    req,files=cfg.get('request'),cfg.get('files',{})
    if not isinstance(req,dict) or not isinstance(files,dict):
        return '请配置实际请求和文件字段'
    mode=cfg.get('mode','json')
    if mode not in ('json','multipart') or (files and mode!='multipart'):
        return '请求方式与文件字段不匹配'
    template=json.dumps([req,files],ensure_ascii=False)
    if not all(s in template for s in ('${reference_data_url}','${prompt}','${model}')):
        return '请求必须明确包含参考图、提示词和模型字段'
    if '${api_key}' in template:
        return '凭据只允许通过服务端 Authorization 发送'
    if any(x not in ('model','prompt','reference_data_url','duration','ratio','resolution') for x in re.findall(r'\$\{([^}]+)\}',template)):
        return '存在未知的请求模板变量'
    poll=cfg.get('poll')
    if not isinstance(poll,dict) or not template_url(poll.get('url')):
        return '缺少已核实的任务查询 URL（含任务编号）'
    if any(not isinstance(poll.get(k),str) or not poll[k].strip() for k in ('id_path','status_path')):
        return '缺少任务编号或状态响应字段'
    suc,fail=poll.get('success'),poll.get('failure')
    if any(not isinstance(x,list) or not x or any(not isinstance(s,str) or not s.strip() for s in x) for x in (suc,fail)):
        return '须配置明确的成功和失败状态'
    if set(x.lower() for x in suc)&set(x.lower() for x in fail):
        return '成功与失败状态重叠'
    # A fixed authenticated content endpoint OR a response field carrying URL/base64.
    if bool(poll.get('content_url'))==bool(poll.get('response_path')):
        return '请选择一种成片返回方式'
    if poll.get('content_url') and not template_url(poll['content_url']):
        return '成片下载地址不符合丛茂智算接口约束'
    if poll.get('response_path') and (not isinstance(poll['response_path'],str) or not poll['response_path'].strip()):
        return '成片响应路径无效'
    hosts=cfg.get('media_hosts',[])
    if not isinstance(hosts,list) or any(not isinstance(h,str) or not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9.-]+\.[a-zA-Z]{2,}',h) or h.lower().endswith(('.local','.internal')) for h in hosts):
        return '媒体下载域名须为明确的域名白名单'
    key=mb.os.getenv(KEY_ENV,'').strip()
    if not key or not key.isascii() or any(c.isspace() or not c.isprintable() for c in key):
        return '未配置有效的服务端视频凭据'
    return ''

def ready(cfg):
    return not problem(cfg)

def spec(cfg):
    issue=problem(cfg)
    data={'available':not issue,'reason':issue or '接口已配置，真实权限及质量仍须联调'}
    if not issue:
        data.update(model=cfg['model'],duration=cfg['duration'],ratio=cfg['ratio'],resolution=cfg['resolution'])
    return data

def make(cfg,params,before_submit,ticket,progress,resume_id=None,on_status=None):
    error=problem(cfg)
    if error:raise mb.ModelError(error)
    key=mb.os.getenv(KEY_ENV,'').strip()
    headers={'Authorization':'Bearer '+key}
    poll=cfg['poll']
    def request(url,method='GET',data=None,headers_extra=None,auth=True):
        if auth and not provider_url(url):raise mb.ModelError('凭据目标地址不匹配')
        hdr={**(headers if auth else {}),**(headers_extra or {})}
        while True:
            if STOP.is_set():raise PollingPaused('服务暂停，稍后继续查询原任务')
            try:
                raw,typ=mb.http(url,method,data,hdr,timeout=30 if method=='GET' else 120)
                break
            except (mb.ModelConnectionError,mb.UpstreamHTTPError) as exc:
                if method!='GET' or isinstance(exc,mb.UpstreamHTTPError) and exc.status not in (408,429,500,502,503,504):raise
                progress(0)
                if on_status:on_status('查询连接暂时中断，等待恢复后继续查询原任务',None)
                if STOP.wait(10):raise PollingPaused('服务暂停，稍后继续查询原任务')
        if typ=='application/json' or raw[:1] in (b'{',b'['):
            return mb.parse_json(raw)
        return raw
    if not resume_id:
        values={'model':cfg['model'],'prompt':params['prompt'],'reference_data_url':params['reference_data_url'],
                'duration':cfg['duration'],'ratio':cfg['ratio'],'resolution':cfg['resolution']}
        fields=mb.resolve(cfg['request'],values)
        if cfg.get('mode','json')=='multipart':
            body,ctype=mb.multipart(fields,cfg.get('files',{}),values)
        else:
            body,ctype=json.dumps(fields,ensure_ascii=False).encode(),'application/json'
        before_submit()
        reply=request(cfg['url'],'POST',body,{'Content-Type':ctype})
        job_id=mb.dig(reply,poll['id_path'])
        if type(job_id) is int:job_id=str(job_id)
        if not isinstance(job_id,str) or not TASK.fullmatch(job_id) or key in job_id:
            raise mb.ModelError('创建任务未取得有效回执；请核对平台记录，勿重新提交')
        ticket(job_id) # checkpoint before querying; enables resume after restart.
    else:
        job_id=resume_id
        if not isinstance(job_id,str) or not TASK.fullmatch(job_id) or key in job_id:
            raise mb.ModelError('任务编号不合法')
    url=poll['url'].replace('${job_id}',job_id)
    success={x.lower() for x in poll['success']};failure={x.lower() for x in poll['failure']}
    attempt=0
    while True:
        attempt+=1
        if attempt>1 and STOP.wait(5):raise PollingPaused('服务暂停，稍后继续查询原任务')
        progress(attempt) # includes cancellation check in worker.
        reply=request(url)
        state=mb.dig(reply,poll['status_path'])
        if not isinstance(state,str) or not state.strip():raise mb.ModelError('任务状态无效，请续查原任务')
        if state.lower() in failure:raise mb.VideoTerminalError('供应商图生视频任务已结束且未成功，请查看平台记录')
        if on_status:
            waiting=state.lower() in ('queued','pending','submitted','waiting')
            on_status('供应商排队中，自动查询原任务' if waiting else '供应商生成中，自动查询原任务',10 if waiting else 30)
        if state.lower() not in success:continue
        if poll.get('content_url'):
            data=request(poll['content_url'].replace('${job_id}',job_id))
        else:
            data=mb.dig(reply,poll['response_path'])
            if isinstance(data,str):
                if data.startswith('https://'):
                    u=urlsplit(data)
                    if u.username is not None or u.port not in (None,443) or u.fragment or u.hostname not in cfg.get('media_hosts',[]):
                        raise mb.ModelError('下载地址不在明确的 HTTPS 媒体白名单')
                    data=request(data,auth=False)
                elif data.startswith('data:'):
                    data=mb.data_parts(data)[1]
                else:
                    try:data=base64.b64decode(data,validate=True)
                    except ValueError:raise mb.ModelError('供应商成片编码无效') from None
        if not isinstance(data,bytes) or len(data)<12 or len(data)>mb.MAX_RESULT or data[4:8]!=b'ftyp':
            raise mb.ModelError('供应商未返回有效 MP4，请续查原任务')
        return data
