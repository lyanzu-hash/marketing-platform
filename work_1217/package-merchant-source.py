"""Bundle editable source and the checked HTML baselines without local runtime data."""
from pathlib import Path
from runpy import run_path
from tempfile import NamedTemporaryFile
from zipfile import ZIP_DEFLATED, ZipFile

WORK = Path(__file__).resolve().parent
ROOT = WORK.parent
DEPLOY = run_path(str(WORK / 'package-merchant-mvp.py'))
ASSETS = ('clerk-portrait.png', 'clerk-cutout.png', 'storefront-illustration.svg',
          'queue-braised-pork.mp3', 'queue-tomato-eggs.mp3')
GUIDE = """# 商家营销助手 V1.2 源码

首先阅读《V1.2真实模型联调与上线验收.md》。丛茂智算图生视频默认关闭，等待正式协议后联调。

work_1217 包含可编辑的前端模块、界面样式、构建和预览脚本。本地商家素材制作/商家营销助手 包含试用服务、模型适配器和模型安装脚本。outputs/商家营销助手_简版方案与原型 包含当前双端 HTML，同时是构建脚本刷新功能模块时使用的基线。

在解压后的根目录运行 Python 3.12 或 3.13。

    python -B work_1217/integrate-smart-video.py
    python -B work_1217/package-merchant-mvp.py

首页点「快速制作美团视频」或「快速制作门店屏幕视频」，选择本店素材直接生成预览；点「行业模板库」查看36个模板。双击 HTML 可试用本机对话和浏览器剪辑。正式营销导出要求 MP4，必要时使用试用服务端转码。语音转写、声音克隆和账号管理需要服务端。安装依赖与语音模型后，可运行以下命令启动本地预览。

    python -B work_1217/preview-merchant.py --open

电脑端使用 http://127.0.0.1:8788/，手机布局使用 http://127.0.0.1:8789/。试用服务器的安装与配置见《商家试用部署.md》。

模型权重、程序依赖、账号数据库、商家上传素材和接口密钥单独保管，不在源码包中。
"""
GAPS = """# 验收状态与待接接口

## 当前可用

- 文字对话可在本机拟方案和调整，支持选素材、保存、预览和导出 MP4。
- 本地语音识别和声音克隆需按部署说明安装模型和依赖，本次没有模型权重，未验证效果。
- 门店、商品、素材和轮播可在试用工具内管理。轮播支持点选视频、原声和配音、静音切换和本机播放窗口。餐饮示例已补齐讲解。
- 本次已准备隔离账号后端回归用例和双端 JS 语法检查；真实浏览器交互、手机、正式域名和实体屏需在部署现场验收。

## 外部接口

| 能力 | 当前进度 | 联调前需要 |
| --- | --- | --- |
| 在线文本理解、文案、分镜与经营建议 | 已接入，使用模拟服务验证 | 服务端项目 Key 和可调用的文本模型 |
| 识图、生图、改图和异步商品图 | 已接入，支持原图、蒙版、任务续查、调用账单与下载 | OpenAI 项目 Key、图片服务令牌、工作台账号及密码 |
| 在线配音与转写 | 已接入文件和实时转写、AI 配音及视频交接 | OpenAI 项目 Key 和音频模型权限 |
| 从参考图生成视频及 AI 修改画面 | 本机可用现有照片和实拍剪辑。已加入独立丛茂智算图生视频适配器和核对入库流程，默认关闭，真实效果待协议及联调验证 | 支持参考图或视频输入的服务地址、模型、认证、任务状态和成品下载协议 |
| 平台自动发布 | 现可导出，再由店主在平台后台上传 | 对应平台的应用权限、商家授权流程和测试商家 |
| 实体门店屏联动 | 本机播放窗口可拖到外接屏并全屏 | 如需远程下发、状态回传或集中管理，提供设备端和控制接口 |
"""


def build():
    runtime, frontend = DEPLOY['RUNTIME'], DEPLOY['FRONTEND']
    files = [runtime / name for name in DEPLOY['RUNTIME_FILES']]
    files += [frontend / name for name in DEPLOY['FRONTEND_FILES']]
    files += [Path('优化说明与上线清单.md'), Path('启动试用版.bat'), Path('P0真实门店验收.md'), Path('V1.2真实模型联调与上线验收.md')]
    files += [path.relative_to(ROOT) for path in WORK.iterdir()
              if path.is_file() and (path.suffix in ('.js', '.css') or
                                     path.name.startswith('integrate-') and path.suffix == '.py')]
    files += [Path('work_1217', name) for name in (*ASSETS, 'preview-merchant.py',
                                                 'package-merchant-mvp.py', 'package-merchant-source.py')]
    launcher = Path('outputs/启动商家营销助手_对话语音预览.bat')
    if (ROOT / launcher).is_file():
        files.append(launcher)
    destination = ROOT / 'outputs' / '商家营销助手_V1.2.1_Python3.13兼容版_完整源码及部署包.zip'
    with NamedTemporaryFile(dir=destination.parent, suffix='.zip', delete=False) as tmp:
        pending = Path(tmp.name)
    try:
        with ZipFile(pending, 'w', compression=ZIP_DEFLATED, compresslevel=6) as archive:
            archive.writestr('源码说明.md', GUIDE)
            archive.writestr('验收状态与待接接口.md', GAPS)
            for path in sorted(set(files)):
                archive.write(ROOT / path, path.as_posix())
        with ZipFile(pending) as archive:
            if archive.testzip() is not None:
                raise ValueError('源码包校验失败')
        pending.replace(destination)
    finally:
        pending.unlink(missing_ok=True)
    print(destination)


if __name__ == '__main__':
    build()
