"""Use project-local dependencies when installed by the desktop launcher."""
import os
import shutil
import sys
from pathlib import Path

# Keep user data beside the portable executable, dependencies in _internal.
FROZEN = getattr(sys, 'frozen', False)
ROOT = Path(sys.executable if FROZEN else __file__).resolve().parent
RUNTIME = Path(sys._MEIPASS) if FROZEN else ROOT / '.runtime'
LATEST_DEMO_DIR = ROOT / 'latest-demo'
if not LATEST_DEMO_DIR.is_dir():
    LATEST_DEMO_DIR = ROOT.parent.parent / 'outputs' / '商家营销助手_简版方案与原型'
LATEST_DEMO_PAGES = {
    '/latest': 'PC端_商家营销助手.html',
    '/latest/desktop': 'PC端_商家营销助手.html',
    '/latest/mobile': '手机端_商家营销助手.html',
}


def load_video_env():
    """Read only video settings from the service directory, never the caller's cwd."""
    path = ROOT / '.env'
    if not path.is_file():
        return
    settings = {}
    for line in path.read_text(encoding='utf-8-sig').splitlines():
        name, sep, value = line.partition('=')
        name = name.strip()
        if not sep or name not in ('TRIAL_ENABLE_AI', 'MARKETING_VIDEO_KEY'):
            continue
        value = value.strip()
        if len(value) >= 2 and value[0] in ("'", '"') and value[-1] == value[0]:
            value = value[1:-1]
        settings[name] = value
    for name, value in settings.items():
        os.environ.setdefault(name, value)


def activate():
    if RUNTIME.is_dir() and str(RUNTIME) not in sys.path:
        sys.path.insert(0, str(RUNTIME))
    if os.name == 'nt':
        for directory in sys.path:
            folder = Path(directory) / 'ffmpeg' / 'binaries' / 'bin'
            if all((folder / name).is_file() for name in ('ffmpeg.exe', 'ffprobe.exe')):
                path = os.environ.get('PATH', '')
                if str(folder) not in path.split(os.pathsep):
                    os.environ['PATH'] = str(folder) + os.pathsep + path
                break


def has_media_tools():
    return bool(shutil.which('ffmpeg') and shutil.which('ffprobe'))
