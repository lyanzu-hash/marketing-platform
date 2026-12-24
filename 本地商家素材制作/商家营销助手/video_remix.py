"""Optional video editing for an authenticated pilot account.

A provider account is separate from text-to-video. The only original media
sent upstream is an encoded, silent video stream. Never forward uploads as-is.
"""
import base64
import json
import math
from pathlib import Path
import re
import tempfile
from urllib.parse import urlsplit

from local_video import _probe, _run
from model_bridge import Bridge, ModelError, CMROUTER_URL, data_parts, model_problem
from runtime import has_media_tools
from trial_store import TrialError, has_ai_quota

MIB = 1024 * 1024
MAX_BYTES = 32 * MIB
MAX_BODY = ((MAX_BYTES + 2) // 3) * 4 + 16384
MAX_SECONDS = 30
LIMITS = dict(max_bytes=MAX_BYTES, min_seconds=1, max_seconds=MAX_SECONDS)


def _configured(cfg):
    """Only allow explicit video-editing mappings with a dedicated credential."""
    if not isinstance(cfg, dict) or cfg.get('enabled') is not True:
        return False
    if cfg.get('adapter') or cfg.get('method', 'POST') != 'POST':
        return False
    if cfg.get('api_key_env') != 'MARKETING_VIDEO_REMIX_KEY' or not cfg.get('model'):
        return False
    try:
        if (model_problem(cfg, 'video') or '${' in cfg['url']
                or cfg['url'].rstrip('/') == CMROUTER_URL):
            return False
        poll = cfg.get('poll') or {}
        if poll and ('${job_id}' not in poll['url']
                     or '${' in poll['url'].replace('${job_id}', '')
                     or urlsplit(poll['url']).netloc != urlsplit(cfg['url']).netloc):
            return False
        template = json.dumps(cfg.get('request', {}))
        files = cfg.get('files', {})
        mapped = ('${source_video}' in files.values() if cfg.get('mode') == 'multipart'
                  else '${source_video}' in template)
        return mapped and '${prompt}' in template
    except (ValueError, TypeError, AttributeError):
        return False


def capability(cfg, enabled, user):
    reason = ''
    if not enabled or not _configured(cfg):
        reason = '服务端暂未配置 AI 视频修改，可先用本机调色。'
    elif not user['ai_limit']:
        reason = '当前账号尚未开通 AI 制作，请联系管理员。'
    elif not has_ai_quota(user):
        reason = '今日 AI 次数已用完，可先用本机调色。'
    elif not has_media_tools():
        reason = '服务端缺少视频处理工具，请联系管理员。'
    return dict(LIMITS, available=not reason, reason=reason)


def _validate(data):
    if data.get('consent') is not True:
        raise TrialError('请先确认视频授权、向模型服务提交画面和文字及可能产生的费用')
    rid, prompt, style = data.get('request_id'), data.get('prompt'), data.get('style', '')
    if not isinstance(rid, str) or not re.fullmatch('[a-zA-Z0-9_-]{8,96}', rid):
        raise TrialError('视频修改请求编号无效')
    if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 500:
        raise TrialError('请填写 1 至 500 字的视频修改要求')
    if not isinstance(style, str) or len(style) > 80:
        raise TrialError('风格请控制在 80 字内')
    if re.search(r'[\0\ud800-\udfff]', prompt + style):
        raise TrialError('请去掉不支持的特殊字符')
    try:
        mime, video = data_parts(data.pop('source_video', None))
    except ModelError:
        raise TrialError('请上传有效的本地视频') from None
    if mime not in ('video/mp4', 'video/webm', 'video/quicktime', 'video/mov'):
        raise TrialError('请使用 MP4、MOV 或 WebM 视频')
    if len(video) > MAX_BYTES:
        raise TrialError('请选择 32 MiB 以内的视频', 413)
    return rid, prompt.strip(), style.strip(), video


def _normalize(raw, folder, *, source):
    """Decode and re-encode both directions. Reject images and remote playlists."""
    if raw[:4] == b'\x1aE\xdf\xa3':
        fmt = 'matroska'
    elif raw[4:8] in (b'ftyp', b'moov', b'mdat', b'wide', b'free'):
        fmt = 'mov'
    else:
        raise ModelError('无法识别视频容器')
    kind = 'upload' if source else 'result'
    path = folder / (kind + '.bin')
    out = folder / (kind + '.mp4')
    path.write_bytes(raw)
    track, audio, seconds = _probe(path)
    w, h = track.get('width', 0), track.get('height', 0)
    if min(w, h) < 2 or max(w, h) > 4096 or w*h > 9_000_000:
        raise ModelError('请使用 4096 像素长边、900 万像素以内的视频')
    # A MediaRecorder WebM may not declare a duration. In that case measure
    # the bounded transcode below. Avoid trusting container duration alone.
    limit = MAX_SECONDS if source else 90
    if not math.isfinite(seconds) or seconds > limit + .05:
        raise ModelError('视频过长或时长异常')
    sound = ['-map', '0:a:0?', '-c:a', 'aac', '-ac', '2', '-b:a', '128k'] if audio and not source else ['-an']
    _run('ffmpeg', [
        '-xerror', '-protocol_whitelist', 'file', '-f', fmt, '-threads', '2', '-i', path,
        '-map', '0:V:0', '-map_metadata', '-1', '-map_chapters', '-1', '-sn', '-dn',
        *sound, '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1',
        '-t', limit + 1, '-fpsmax', '30', '-c:v', 'libx264', '-threads', '2',
        '-pix_fmt', 'yuv420p', '-crf', '20', '-preset', 'veryfast',
        '-fs', (MAX_BYTES if source else 90*MIB) + MIB, '-movflags', '+faststart', out
    ])
    video, has_audio, measured = _probe(out)
    if (not video or (source and has_audio) or not 1 <= measured <= limit + .05
            or int(video.get('nb_frames', 0)) < 2
            or out.stat().st_size > (MAX_BYTES if source else 90*MIB)):
        raise ModelError('视频帧数、时长或大小异常')
    return out.read_bytes()


def render(cfg, data, charge):
    """Invoke once, accounting for the request immediately before provider I/O."""
    request_id, prompt, style, upload = _validate(data)
    with tempfile.TemporaryDirectory(prefix='merchant-edit-') as temp:
        folder = Path(temp)
        try:
            silent = _normalize(upload, folder, source=True)
        except (ModelError, ValueError, TypeError, OverflowError):
            raise TrialError('无法处理原视频，请用 1 至 30 秒、长边不超过 4096 像素的完整视频') from None
        del upload
        # Per-request bridge keeps the global meter intact for all other jobs.
        provider = Bridge({'models': {'video_remix': cfg}})
        provider.before_request = lambda kind: charge(request_id)
        try:
            task = prompt
            if style and '${style}' not in json.dumps(cfg.get('request', {})):
                task += '\n画面风格：' + style
            result = provider.call('video_remix', {
                'source_video': 'data:video/mp4;base64,' + base64.b64encode(silent).decode('ascii'),
                'prompt': task, 'style': style, 'request_id': request_id
            })
        except TrialError:
            raise
        except (ModelError, ValueError, TypeError, KeyError, AttributeError, OverflowError):
            # Provider response text, credentials and signed URLs are private.
            raise TrialError('视频服务未返回可用结果，请核对调用记录后再决定是否重新提交', 502) from None
        try:
            return _normalize(result, folder, source=False)
        except (ModelError, ValueError, TypeError, OverflowError):
            raise TrialError('视频服务返回的文件不可播放，请联系管理员核对原任务', 502) from None
