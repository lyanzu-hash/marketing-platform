"""Build the invitation-pilot source deployment package using an explicit file list."""
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZIP_DEFLATED, ZipFile


ROOT = Path(__file__).resolve().parents[1]
RUNTIME = Path("本地商家素材制作", "商家营销助手")
FRONTEND = Path("outputs", "商家营销助手_简版方案与原型")
RUNTIME_FILES = (
    "Dockerfile.trial", "Dockerfile.trial.dockerignore", "compose.trial.yaml",
    "Caddyfile.trial", "trial.env.sample", "商家试用部署.md", "requirements.txt",
    "runtime.py", "server.py", "model_bridge.py", "cm_i2v.py", "local_video.py", "video_remix.py",
    "voice_clone.py", "安装声音模型.py", "speech_input.py", "安装语音识别模型.py",
    "local_materials.py", "phone_access.py", "trial_server.py", "trial_store.py", "consultation.py",
    "trial_backup.py", "trial.html", "trial.js", "trial.css", "config.example.json",
    "online_materials.py", "online-materials.html", "online-materials.js", "online-pcm.js",
    "AI商家营销_移动端交互Demo_V2.html", "editor_media.py", "privacy.html", "test_release_smoke.py", "test_cm_i2v.py", "test_frontend_contract.cjs", "test_p0_contract.cjs",
)
FRONTEND_FILES = ("PC端_商家营销助手.html", "手机端_商家营销助手.html", "demo-media.js")
ENTRY = f"""# 商家营销助手 MVP 邀请试用

从 `{RUNTIME.as_posix()}` 目录中的《商家试用部署.md》开始，按说明在本机试跑或在单台 Linux 主机部署。

管理员从「我的账号」打开管理后台生成邀请码。商家凭邀请码注册，登录后点「创建我的门店」，选择行业。

## 从首页一句话开始

在首页输入「周末想推草莓，19.9 元一盒，想让顾客到店买」，发送后会看到制作方案和三个建议镜头。继续说「改成 15 秒，开头先拍特写」就能调整。方案合适时选素材制作。想逐项核对，可点「分步调整」，依次查看内容、画面、关注点、尺寸。

每条短片可选 0–3 个顾客关注点，也能点「自定义问题」写下顾客原话。每项单独填写，未核实的回答留空即可，不会写入字幕。美团视频可直接勾选一个或多个尺寸。「两端接力」导出的工程会携带问题、回答和所选尺寸。

## 用语音修改方案

首页和对话输入框旁都可以点麦克风。说「改成十五秒，开头先拍特写」，点「说完了」，核对识别出的文字后再发送。原录音只在当前试用服务器上转成文字，服务不保存原音。也可直接打字。

在应用目录执行 `python 安装语音识别模型.py`。若断网，可用 `python 安装语音识别模型.py --from-dir 缓存目录`。识别语音消息和克隆配音的模型可分别安装，部署包内不含模型。

## 用自己的声音做数字主播

在对话方案里点「数字人配音 → 克隆我的声音」，也可以从首页进入「数字主播」直接点「声音克隆」。请只使用本人录音。提供 3–15 秒清晰样音，照实填写原话，口播稿每次最多 120 字。生成后先试听，再核对字幕。

部署包不含模型。在应用目录执行 `python 安装声音模型.py`，或用 `python 安装声音模型.py --from-dir 缓存目录` 离线安装。Docker 默认只读挂载宿主机的 `./voice-models` 到 `/models`。请按《商家试用部署.md》配置服务，直接打开 HTML 无法调用声音模型。商业使用前请核实模型、词典、声音和生成内容的使用授权。

## 使用模板或已有素材

首页点「智能成片」，选择「模板跟拍」或「用已有视频」。

「模板跟拍」可以直接看行业样片。点「拍同款」，按照分镜提示拍摄、上传或选用本店素材，再填写资料、选择尺寸，点「生成同款视频」后预览。每段实拍自动保存在当前浏览器的本店素材库，重拍只替换当前镜头。

「用已有视频」可以上传视频或从素材库选择。「一条视频做多个版本」支持单选、多选，生成后可切换预览和下载。选择「我想模仿这条视频」可按参考片节奏拍摄自己的素材。画面调色可直接在本机完成，AI 修改需单独配置兼容的视频编辑服务。只有照片时，从首页选「照片成片」，系统按原图编排短片。

美团版点「下载视频」可选「仅视频」或「美团发布包」。默认只选当前预览尺寸，制作时多选的比例会带入下载窗口。只下载一个尺寸的视频会得到一个 MP4，多个尺寸合并成一个 ZIP。发布包另含封面、文案和清单。由店主在已开通的商家后台上传并关联商品，回到「作品与复盘」手动登记结果。门店版可选屏幕尺寸、加入轮播、排序和试播。外接显示器可使用浏览器播放窗口。

账号保存在服务端。工作区优先保存在当前浏览器，可在「我的账号 → 跨设备同步」主动云端备份、恢复（80 MiB 上限）或删除。换设备前也可用「两端接力」导出单条工程，成片文件请单独下载。重要成片请另存。公网邀请试用需要 Linux 主机、持久存储、域名和 HTTPS，部署后请用真实手机验收。
"""


def build():
    paths = [RUNTIME / name for name in RUNTIME_FILES]
    paths += [FRONTEND / name for name in FRONTEND_FILES]
    paths += [Path("启动试用版.bat"), Path("优化说明与上线清单.md"), Path("P0真实门店验收.md"), Path("V1.2真实模型联调与上线验收.md")]
    for path in paths:
        if not (ROOT / path).is_file():
            raise FileNotFoundError(path)

    destination = ROOT / "outputs" / "商家营销助手_V1.2.1_Python3.13兼容版_邀请试用部署包.zip"
    with NamedTemporaryFile(dir=destination.parent, suffix=".zip", delete=False) as output:
        temporary = Path(output.name)
    try:
        with ZipFile(temporary, "w", compression=ZIP_DEFLATED, compresslevel=6) as archive:
            archive.writestr("先读我.md", ENTRY)
            for path in paths:
                archive.write(ROOT / path, path.as_posix())
        with ZipFile(temporary, "r") as archive:
            if (failed := archive.testzip()) is not None:
                raise ValueError(f"Archive integrity check failed for {failed}")
        temporary.replace(destination)
    finally:
        temporary.unlink(missing_ok=True)
    print(destination)


if __name__ == "__main__":
    build()
