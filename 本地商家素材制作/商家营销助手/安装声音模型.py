"""Install only the verified ZipVoice inference assets. Requires Python 3.12 或 3.13."""
import argparse
import hashlib
from pathlib import Path
import sys
import tarfile
from tempfile import TemporaryDirectory
from urllib.request import Request, urlopen


MODEL = 'sherpa-onnx-zipvoice-distill-int8-zh-en-emilia'
ARCHIVE = MODEL + '.tar.bz2'
RELEASE = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/'
SOURCES = {
    ARCHIVE: ('tts-models', 109162785, '77219c8b40f4ee8d73a7f902305ff6c1128ef9b54461c41b4ca6ed890b6c2803'),
    'vocos_24khz.onnx': ('vocoder-models', 54157409, 'bcb3b970e384161c4d634f0bb9e999ff1c471b34c9bc0b1049a5014065ed3cc0'),
    'lexicon-en-us.txt': ('tts-models', 6305773, '8b67ae549a465eee78f92ecb74644ad90c3c58ce65f19c68baf85878a10ef73a'),
}
WEIGHTS = {
    'decoder.int8.onnx': (124657100, '3cc2e08a96610d7ea1b227398e97cdbbe0414499741d3aec0b8113db2a2ab251'),
    'encoder.int8.onnx': (5570211, 'f2de9a761a85e5ddd125dee6e05bad1c7ee92c11b83b4d775dab216a6aa41379'),
    'tokens.txt': (2570, 'ce98c1afc5f7a20c2484dffdd68a1fff0a4a2cc707328833750c4476c37cdbda'),
    'lexicon.txt': (1727147, 'c94b049d970e971acdc2a7e5e7b23ca594222a9d640e417c711f2ad1e7bb7d46'),
}


def copy_verified(src, dest, size, checksum):
    digest = hashlib.sha256()
    count = 0
    with dest.open('xb') as out:
        while chunk := src.read(1024 * 1024):
            count += len(chunk)
            if count > size:
                raise ValueError(f'{dest.name} 的大小超出预期，已停止安装。')
            digest.update(chunk)
            out.write(chunk)
    if count != size or digest.hexdigest() != checksum:
        raise ValueError(f'{dest.name} 校验失败，请重新获取与脚本相同版本的文件。')
    dest.chmod(0o644)


def unpack(archive, folder):
    # Create paths only from our allowlist. Never extract links, metadata,
    # sample voices, or directories named by the archive.
    pending = {MODEL + '/' + name: name for name in WEIGHTS}
    folder.mkdir()
    folder.chmod(0o755)
    with tarfile.open(archive, 'r|bz2') as tar:
        for member in tar:
            name = pending.pop(member.name, None)
            if not name:
                continue
            if not member.isfile() or member.size != WEIGHTS[name][0]:
                raise ValueError(f'{name} 的格式或大小有误。')
            with tar.extractfile(member) as source:
                copy_verified(source, folder / name, *WEIGHTS[name])
    if pending:
        raise ValueError('模型包缺少 ' + '、'.join(pending.values()))


def install(output, cache):
    output = output.expanduser().absolute()
    if output.is_symlink() or output.is_junction():
        raise ValueError('安装目录不能是链接，请用 --output 指定实际目录。')
    targets = [output / name for name in ('vocos_24khz.onnx', 'lexicon-en-us.txt', MODEL)]
    if any(p.exists() or p.is_symlink() for p in targets):
        required = {output / MODEL / k: v for k, v in WEIGHTS.items()}
        required.update({output / k: v[1:] for k, v in SOURCES.items() if k != ARCHIVE})
        for path, (size, checksum) in required.items():
            if path.is_file() and path.stat().st_size == size:
                with path.open('rb') as src:
                    if hashlib.file_digest(src, 'sha256').hexdigest() == checksum:
                        continue
            raise ValueError('目标目录已有其他内容或模型不完整。请用 --output 指定一个新目录。')
        print('已安装，所有模型文件校验通过。', output)
        return
    output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix='.voice-install-', dir=output.parent) as staging:
        stage = Path(staging)
        for name, (release, size, digest) in SOURCES.items():
            print('读取并校验' if cache else '下载并校验', name, flush=True)
            if cache:
                source = (cache.expanduser() / name).open('rb')
            else:
                source = urlopen(Request(RELEASE + release + '/' + name,
                                         headers={'User-Agent': 'MerchantVoiceInstaller/1'}), timeout=90)
            with source:
                copy_verified(source, stage / name, size, digest)
        unpack(stage / ARCHIVE, stage / MODEL)
        # Publish only after all three downloads and all extracted files pass.
        if not output.exists():
            output.mkdir()
            output.chmod(0o755)
        if any(p.exists() or p.is_symlink() for p in targets):
            raise ValueError('目标目录已变化，未覆盖现有文件。')
        for name in ('vocos_24khz.onnx', 'lexicon-en-us.txt', MODEL):
            (stage / name).rename(output / name)
    print('本地声音模型已安装。', output)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='安装并核验本地声音克隆模型。商业使用前请核实相关授权。')
    parser.add_argument('--from-dir', type=Path, help='离线安装，只读取本地缓存内的三个原始文件')
    parser.add_argument('--output', type=Path, default=Path(__file__).resolve().with_name('voice-models'),
                        help='安装到指定空目录，默认在本脚本旁的 voice-models')
    args = parser.parse_args()
    try:
        install(args.output, args.from_dir)
    except (OSError, ValueError, tarfile.TarError, EOFError) as error:
        print('未完成安装。', error, file=sys.stderr)
        sys.exit(1)
