"""Install only the two files needed by the Chinese Paraformer recognizer."""
import argparse
import hashlib
from http.client import HTTPException
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from urllib.request import Request, urlopen


MODEL = 'sherpa-onnx-paraformer-zh-small-2024-03-09'
REVISION = '63ddc3cd0f2810b68289a7b3876e62ef5d53d6df'
REPO = f'https://huggingface.co/csukuangfj/{MODEL}/resolve/{REVISION}/'
FILES = {
    'model.int8.onnx': (81828675, '3ef6c19369b912f7caf3cef8e545c5ccd1a33d9d7ec792a46668dc41c4b229ec'),
    'tokens.txt': (75352, '4b2d964e18b9cf139b473003b6698fb2ed9a2a5ec55b93daa677b28f578897aa'),
}


def verify(folder):
    for name, (size, sha) in FILES.items():
        source = folder / name
        if source.is_file() and source.stat().st_size == size:
            with source.open('rb') as f:
                if hashlib.file_digest(f, 'sha256').hexdigest() == sha:
                    continue
        raise ValueError(f'{name} 校验失败。请检查文件是否完整，并核对版本。')


def fetch(out, name, size, cache):
    with out.open('xb') as dest:
        for attempt in range(8):
            offset = dest.tell()
            if offset == size:
                break
            try:
                if cache:
                    src = (cache / name).open('rb')
                else:
                    headers = {'Accept-Encoding': 'identity', 'Range': f'bytes={offset}-{size-1}'}
                    src = urlopen(Request(REPO + name, headers=headers), timeout=60)
                with src:
                    if not cache and offset and src.headers.get('Content-Range') != f'bytes {offset}-{size-1}/{size}':
                        raise ValueError('服务器不支持断点续传，请改用离线安装。')
                    while chunk := src.read(1024 * 1024):
                        if dest.tell() + len(chunk) > size:
                            raise ValueError(name + ' 大小有误，已停止安装。')
                        dest.write(chunk)
            except (HTTPException, OSError):
                if cache or attempt == 7:
                    raise
            if cache:
                break
    out.chmod(0o644)


def install(output, cache):
    root = output.expanduser().absolute()
    folder = root / MODEL
    if folder.is_symlink() or folder.is_junction():
        raise ValueError('模型目录不能是链接，请指定实际目录。')
    if folder.exists():
        verify(folder)
        print('语音识别模型已安装，校验通过。', folder)
        return
    if cache:
        cache = cache.expanduser()
        if (cache / MODEL).is_dir():
            cache = cache / MODEL
    root.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix='.speech-install-', dir=root) as temp:
        stage = Path(temp) / MODEL
        stage.mkdir()
        stage.chmod(0o755)
        for name, (size, _) in FILES.items():
            print('读取' if cache else '下载', name, flush=True)
            fetch(stage / name, name, size, cache)
        verify(stage)
        stage.rename(folder)
    print('本地语音识别模型已安装。', folder)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='安装并校验语音消息转文字模型。')
    parser.add_argument('--from-dir', type=Path, help='离线读取 model.int8.onnx 和 tokens.txt 的目录')
    parser.add_argument('--output', type=Path, default=Path(__file__).resolve().with_name('voice-models'),
                        help='模型根目录，默认在本脚本旁的 voice-models')
    args = parser.parse_args()
    try:
        install(args.output, args.from_dir)
    except (OSError, HTTPException, ValueError) as exc:
        print('未完成安装。', exc, file=sys.stderr)
        sys.exit(1)
