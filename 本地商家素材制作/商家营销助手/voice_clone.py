"""Local ZipVoice synthesis. The server never writes sample audio or transcripts."""
from array import array
import base64
import binascii
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import struct
import subprocess
import sys
import threading
import unicodedata
import wave


MAX_BODY = 1024 * 1024
RATE = 24000
MODEL = 'sherpa-onnx-zipvoice-distill-int8-zh-en-emilia'
VOCODER = 'vocos_24khz.onnx'
FILES = ('tokens.txt', 'lexicon.txt', 'encoder.int8.onnx', 'decoder.int8.onnx')
_slot = threading.BoundedSemaphore(1)


class VoiceUnavailable(ValueError):
    """The service cannot complete this operation right now."""


def _models():
    return Path(os.getenv('MERCHANT_VOICE_MODELS') or Path(__file__).with_name('voice-models')).resolve()


def capability():
    try:
        root = _models()
        paths = [root / VOCODER, *(root / MODEL / name for name in FILES)]
        if not all(p.is_file() and p.stat().st_size and os.access(p, os.R_OK) for p in paths):
            reason = '此服务尚未安装完整的本地声音克隆模型。'
        elif not all(importlib.util.find_spec(name) for name in ('sherpa_onnx', 'numpy')):
            reason = '本地声音引擎尚未安装，请联系管理员。'
        else:
            reason = ''
    except (OSError, RuntimeError, ValueError):
        reason = '暂时无法读取本地声音模型。'
    return {'available': not reason, 'reason': reason}


def _words(value, name, limit):
    if not isinstance(value, str) or not value.strip():
        raise ValueError('请填写' + name + '。')
    value = ' '.join(value.split())
    if len(value) > limit:
        raise ValueError(f'{name}最多 {limit} 字，请缩短后再试。')
    if any(unicodedata.category(c).startswith('C') for c in value):
        raise ValueError(name + '含有无法识别的字符。')
    if not re.search(r'[\u3400-\u9fffA-Za-z0-9]', value):
        raise ValueError('请在' + name + '中填写可朗读的文字。')
    return value


def _sample(encoded):
    invalid = '请使用单声道、24 kHz、16 位 PCM 格式的 WAV 样音。'
    if not isinstance(encoded, str) or not encoded or len(encoded) > MAX_BODY:
        raise ValueError(invalid)
    try:
        raw = base64.b64decode(encoded, validate=True)
        if raw[:4] != b'RIFF' or int.from_bytes(raw[4:8], 'little') != len(raw) - 8:
            raise wave.Error('invalid RIFF')
        with wave.open(io.BytesIO(raw), 'rb') as wav:
            if (wav.getnchannels(), wav.getsampwidth(), wav.getframerate(), wav.getcomptype()) != (1, 2, RATE, 'NONE'):
                raise wave.Error('invalid format')
            count = wav.getnframes()
            pcm = wav.readframes(count)
            if len(pcm) != count * 2:
                raise wave.Error('truncated')
    except (wave.Error, ValueError, binascii.Error, EOFError, OSError, struct.error, IndexError):
        raise ValueError(invalid) from None
    if not 3 * RATE <= count <= 15 * RATE:
        raise ValueError('请录制 3 到 15 秒的样音。')
    samples = array('h', pcm)
    if sys.byteorder != 'little':
        samples.byteswap()
    if max(samples) - min(samples) < 256:
        raise ValueError('样音声音太小，请靠近麦克风重新录制。')
    return pcm


def render(data) -> bytes:
    """Validate the request before starting the crash-isolated CPU worker."""
    if not isinstance(data, dict) or data.get('consent') is not True:
        raise ValueError('请确认这是本人的声音，或已获得声音本人的明确授权。')
    text = _words(data.get('text'), '口播稿', 120)
    transcript = _words(data.get('transcript'), '样音原话', 180)
    pcm = _sample(data.get('audio'))
    status = capability()
    if not status['available']:
        raise VoiceUnavailable(status['reason'])
    if not _slot.acquire(blocking=False):
        raise VoiceUnavailable('正在生成另一段配音，请稍后再试。')
    try:
        # No recordings in command arguments, temporary files, or native logs.
        header = json.dumps([transcript, text], ensure_ascii=True).encode('ascii')
        env = dict(os.environ, OPENBLAS_NUM_THREADS='1', OMP_NUM_THREADS='2',
                   PYTHONPATH=os.pathsep.join(os.path.abspath(p) for p in sys.path if p))
        try:
            result = subprocess.run(
                [sys.executable, '-B', str(Path(__file__).resolve()), '--synthesize'],
                cwd=_models(), env=env, input=header + b'\n' + pcm, timeout=90,
                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        except subprocess.TimeoutExpired:
            raise VoiceUnavailable('配音生成超时，请缩短口播稿后重试。') from None
        except OSError:
            raise VoiceUnavailable('无法启动本地声音引擎，请联系管理员。') from None
        if result.returncode == 2:
            raise ValueError('未能生成清晰的配音，请核对样音原话，并尽量使用中文。')
        if result.returncode or result.stdout[:4] != b'RIFF' or result.stdout[8:12] != b'WAVE':
            raise VoiceUnavailable('本地配音失败，请稍后重试或联系管理员检查模型。')
        return result.stdout
    finally:
        _slot.release()


def _spoken(text):
    # The bundled Chinese lexicon has no Arabic digits. Keep prices, fractions
    # and common measurements audible rather than silently dropping them.
    digits = '零一二三四五六七八九'
    table = str.maketrans('0123456789', digits)

    def number(match):
        integer, _, decimal = match.group(1).partition('.')
        if integer.startswith('0') or len(integer) > 5 or text[match.end():].startswith('年'):
            value = integer.translate(table)
        else:
            value = ''
            gap = False
            for index, digit in enumerate(integer):
                place = len(integer) - index - 1
                if digit == '0':
                    gap = True
                    continue
                if gap:
                    value += '零'
                    gap = False
                if not (digit == '1' and place == 1 and not value):
                    value += digits[int(digit)]
                value += ('', '十', '百', '千', '万')[place]
        if decimal:
            value += '点' + decimal.translate(table)
        return '百分之' + value if match.group(2) else value

    text = unicodedata.normalize('NFKC', text)
    units = {'g': '克', 'kg': '千克', 'ml': '毫升', 'l': '升'}
    text = re.sub(r'(?<=[0-9])\s*(kg|g|ml|l)(?![a-z])',
                  lambda m: units[m.group(1).lower()], text, flags=re.I)
    return re.sub(r'([0-9]+(?:\.[0-9]+)?)(%?)', number, text)


def _synthesize():
    # Only the worker imports native dependencies. Loading or running a broken
    # model must not take down the trial HTTP process.
    import numpy as np
    import sherpa_onnx

    transcript, text = json.loads(sys.stdin.buffer.readline(4096))
    reference = np.frombuffer(sys.stdin.buffer.read(), dtype='<i2').astype('float32') / 32768
    lexicon = MODEL + '/lexicon.txt'
    if Path('lexicon-en-us.txt').is_file():
        lexicon += ',lexicon-en-us.txt'
    zipvoice = sherpa_onnx.OfflineTtsZipvoiceModelConfig(
        tokens=MODEL + '/tokens.txt', lexicon=lexicon,
        encoder=MODEL + '/encoder.int8.onnx', decoder=MODEL + '/decoder.int8.onnx',
        vocoder=VOCODER)
    config = sherpa_onnx.OfflineTtsConfig(model=sherpa_onnx.OfflineTtsModelConfig(
        zipvoice=zipvoice, debug=False, num_threads=2, provider='cpu'))
    if not config.validate():
        raise RuntimeError('model configuration')
    tts = sherpa_onnx.OfflineTts(config)
    options = sherpa_onnx.GenerationConfig()
    options.reference_audio = reference
    options.reference_sample_rate = RATE
    options.reference_text = _spoken(transcript)
    options.num_steps = 4
    options.extra['min_char_in_sentence'] = '30'
    audio = tts.generate(_spoken(text), options)
    samples = np.asarray(audio.samples, dtype=np.float32)
    if (audio.sample_rate != RATE or not 0 < samples.size <= RATE * 90
            or not np.isfinite(samples).all() or np.max(np.abs(samples)) < 0.001):
        raise SystemExit(2)
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as wav:
        wav.setparams((1, 2, RATE, 0, 'NONE', 'not compressed'))
        wav.writeframes((np.clip(samples, -1, 1) * 32767).astype('<i2').tobytes())
    return buf.getvalue()


if __name__ == '__main__' and sys.argv[1:] == ['--synthesize']:
    if sys.platform.startswith('linux'):
        import resource
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    # Keep stdout for binary results only, even if a native library prints.
    with os.fdopen(os.dup(sys.stdout.fileno()), 'wb') as response:
        os.dup2(sys.stderr.fileno(), sys.stdout.fileno())
        response.write(_synthesize())
