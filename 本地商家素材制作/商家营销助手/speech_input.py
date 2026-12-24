"""Transcribe a short microphone message locally with offline Paraformer."""
from array import array
import base64
import importlib.util
import io
import os
from pathlib import Path
import re
import struct
import subprocess
import sys
import threading
import wave


MAX_BODY = 1_200_000
RATE = 16000
MODEL = 'sherpa-onnx-paraformer-zh-small-2024-03-09'
_slot = threading.BoundedSemaphore(1)


class SpeechUnavailable(ValueError):
    """Local speech recognition is not available at the moment."""


def _folder():
    root = os.getenv('MERCHANT_VOICE_MODELS') or Path(__file__).with_name('voice-models')
    return Path(root).resolve() / MODEL


def capability():
    try:
        files = [_folder() / name for name in ('model.int8.onnx', 'tokens.txt')]
        if not all(p.is_file() and p.stat().st_size and os.access(p, os.R_OK) for p in files):
            reason = '尚未安装本地语音识别模型，可以先打字发送。'
        elif not all(importlib.util.find_spec(name) for name in ('sherpa_onnx', 'numpy')):
            reason = '尚未安装语音识别依赖，请联系管理员。'
        else:
            reason = ''
    except (OSError, RuntimeError, ValueError):
        reason = '无法读取本地语音识别模型。'
    return {'available': not reason, 'reason': reason}


def _pcm(data):
    encoded = data.get('audio') if isinstance(data, dict) else None
    if not isinstance(encoded, str) or not 0 < len(encoded) <= MAX_BODY:
        raise ValueError('请重新录制一条 25 秒以内的语音。')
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
    except (wave.Error, ValueError, EOFError, OSError, struct.error, IndexError):
        raise ValueError('语音需要单声道、16 kHz、16 位 PCM 格式的 WAV。') from None
    if not 8800 <= count <= 25 * RATE:
        raise ValueError('语音时长需在 0.55 到 25 秒之间，请重新录制。')
    samples = array('h', pcm)
    if sys.byteorder != 'little':
        samples.byteswap()
    if max(samples) - min(samples) < 160:
        raise ValueError('没有听清，请靠近麦克风再说一次。')
    return pcm


def render(data) -> dict:
    """Use an anonymous pipe for the recording. Only text leaves the worker."""
    pcm = _pcm(data)
    status = capability()
    if not status['available']:
        raise SpeechUnavailable(status['reason'])
    if not _slot.acquire(blocking=False):
        raise SpeechUnavailable('语音识别正忙，请稍后重试。')
    try:
        env = dict(os.environ, OPENBLAS_NUM_THREADS='1', OMP_NUM_THREADS='2',
                   PYTHONPATH=os.pathsep.join(os.path.abspath(p) for p in sys.path if p))
        try:
            result = subprocess.run(
                [sys.executable, '-B', str(Path(__file__).resolve()), '--recognize'],
                input=pcm, cwd=_folder(), env=env, timeout=35,
                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        except subprocess.TimeoutExpired:
            raise SpeechUnavailable('语音识别超时，可以改为打字发送。') from None
        except OSError:
            raise SpeechUnavailable('暂时无法启动语音识别服务。') from None
        if result.returncode:
            raise SpeechUnavailable('语音识别失败，请稍后重试或联系管理员。')
        text = result.stdout.decode('utf-8').strip()
        if not re.search(r'[\u3400-\u9fffA-Za-z0-9]', text):
            raise ValueError('没有听清，请再说一次。')
        return {'text': text}
    finally:
        _slot.release()


def _recognize():
    import numpy as np
    import sherpa_onnx

    samples = np.frombuffer(sys.stdin.buffer.read(), dtype='<i2').astype('float32') / 32768
    asr = sherpa_onnx.OfflineRecognizer.from_paraformer(
        paraformer='model.int8.onnx', tokens='tokens.txt', num_threads=2,
        sample_rate=RATE, provider='cpu', debug=False)
    stream = asr.create_stream()
    stream.accept_waveform(RATE, samples)
    asr.decode_stream(stream)
    return stream.result.text


if __name__ == '__main__' and sys.argv[1:] == ['--recognize']:
    if sys.platform.startswith('linux'):
        import resource
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    with os.fdopen(os.dup(sys.stdout.fileno()), 'wb') as response:
        os.dup2(sys.stderr.fileno(), sys.stdout.fileno())
        response.write(_recognize().encode('utf-8'))
