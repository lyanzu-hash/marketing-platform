"""Authenticated browser-export WebM to MP4 fallback; no external media access."""
import base64
import binascii
import json
import subprocess
import tempfile
from pathlib import Path

from trial_store import TrialError

MAX_VIDEO = 40 * 1024 * 1024
MAX_BODY = (MAX_VIDEO * 4 // 3) + 4096
MEDIA = ['-protocol_whitelist', 'file', '-format_whitelist', 'matroska,webm']


def decode(payload):
    value = payload.get('video')
    if not isinstance(value, str) or len(value) > MAX_BODY:
        raise TrialError('转码视频超过40 MiB，请降低分辨率', 413)
    try:
        data = base64.b64decode(value, validate=True)
    except (ValueError, binascii.Error):
        raise TrialError('视频数据格式无效') from None
    if not data or len(data) > MAX_VIDEO or data[:4] != b'\x1a\x45\xdf\xa3':
        raise TrialError('仅支持40 MiB以内的WebM视频')
    return data


def transcode(data):
    with tempfile.TemporaryDirectory(prefix='merchant-transcode-') as folder:
        src, out = Path(folder)/'input.webm', Path(folder)/'output.mp4'
        src.write_bytes(data)
        try:
            probe = subprocess.run(['ffprobe','-v','error',*MEDIA,'-show_entries',
                'stream=codec_type,width,height:format=duration','-of','json',str(src)],
                capture_output=True,check=True,timeout=15)
            info = json.loads(probe.stdout)
            streams = info.get('streams',[])
            video = next((s for s in streams if s.get('codec_type')=='video'),None)
            if (not video or not 1 <= video.get('width',0) <= 2160
                    or not 1 <= video.get('height',0) <= 2160
                    or float(info.get('format',{}).get('duration',0))>120):
                raise TrialError('转码仅支持120秒以内、最长边2160像素的视频')
            subprocess.run(['ffmpeg','-v','error','-nostdin','-y',*MEDIA,'-threads','2',
                '-i',str(src),'-map','0:v:0','-map','0:a:0?','-t','120',
                '-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2','-c:v','libx264','-preset','veryfast',
                '-crf','21','-threads','2','-pix_fmt','yuv420p','-c:a','aac','-b:a','128k',
                '-movflags','+faststart','-fs',str(80*1024*1024),str(out)],
                capture_output=True,check=True,timeout=100)
            if not out.is_file() or out.stat().st_size>=80*1024*1024:
                raise TrialError('成片过大，请降低分辨率后重试')
            return out.read_bytes()
        except (subprocess.SubprocessError,OSError,ValueError,TypeError) as exc:
            if isinstance(exc,TrialError): raise
            raise TrialError('转码失败，请尝试缩短视频或更换浏览器',422) from None
