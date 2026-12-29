"""Personal video credential storage. Only ciphertext is written to disk."""
import ctypes as ct
from ctypes import wintypes as wt
import os
import re
import tempfile
from pathlib import Path


class _Blob(ct.Structure):
    _fields_ = [('size', wt.DWORD), ('data', ct.c_void_p)]


def _dpapi(value, *, protect):
    if os.name != 'nt':
        raise OSError('Windows DPAPI unavailable')
    crypt = ct.WinDLL('crypt32', use_last_error=True)
    fn = crypt.CryptProtectData if protect else crypt.CryptUnprotectData
    fn.argtypes = [ct.POINTER(_Blob), ct.c_void_p, ct.c_void_p, ct.c_void_p,
                   ct.c_void_p, wt.DWORD, ct.POINTER(_Blob)]
    fn.restype = wt.BOOL
    buf = ct.create_string_buffer(value)
    src, dst = _Blob(len(value), ct.addressof(buf)), _Blob()
    try:
        # CRYPTPROTECT_UI_FORBIDDEN only. No machine-wide decryption.
        if not fn(ct.byref(src), None, None, None, None, 1, ct.byref(dst)):
            raise OSError('DPAPI failed')
        return ct.string_at(dst.data, dst.size)
    finally:
        ct.memset(ct.addressof(buf), 0, ct.sizeof(buf))
        if dst.data:
            ct.memset(dst.data, 0, dst.size)
            ct.windll.kernel32.LocalFree(ct.c_void_p(dst.data))


def valid(key):
    return isinstance(key, str) and re.fullmatch(r'[!-~]{8,512}', key) is not None


def load(path):
    try:
        with path.open('rb') as src:
            data = src.read(16385)
        if not 0 < len(data) <= 16384:
            raise ValueError
        key = _dpapi(data, protect=False).decode('ascii')
        if not valid(key):
            raise ValueError
        return key
    except FileNotFoundError:
        return ''
    except (OSError, ValueError):
        raise ValueError('无法读取加密密钥，请使用原 Windows 账户或重新配置。') from None


def save(path, key):
    if not valid(key):
        raise ValueError('请检查密钥格式，不含 Bearer 前缀和空格')
    pending = None
    try:
        sealed = _dpapi(key.encode('ascii'), protect=True)
        with tempfile.NamedTemporaryFile(dir=path.parent, suffix='.dpapi', delete=False) as f:
            pending = Path(f.name)
            f.write(sealed)
            f.flush()
            os.fsync(f.fileno())
        if load(pending) != key:
            raise ValueError
        pending.replace(path)
    except (OSError, ValueError):
        raise ValueError('本机加密保存失败，原密钥未更改。') from None
    finally:
        if pending is not None:
            pending.unlink(missing_ok=True)


if __name__ == '__main__':
    import argparse
    import getpass
    import sys
    import runtime
    parser=argparse.ArgumentParser(description='管理当前 Windows 账户的丛茂智算视频密钥，重启个人服务后生效。')
    parser.add_argument('action',choices=['save','clear'])
    args=parser.parse_args()
    if not sys.stdin.isatty():
        raise SystemExit('请在本机交互式终端中操作。')
    target=runtime.ROOT/'.personal-video'/'video-key.dpapi'
    if args.action=='save':
        target.parent.mkdir(exist_ok=True)
        save(target,getpass.getpass('丛茂智算密钥（输入不显示） ').strip())
        print('密钥已加密保存。系统环境变量和 .env 优先，如已配置请同步修改并重启服务。')
    elif input('输入 CLEAR 确认删除本机密钥 ').strip()=='CLEAR':
        target.unlink(missing_ok=True)
        print('已清除本机加密文件。系统环境变量和 .env 内的密钥未更改，请重启服务。')
