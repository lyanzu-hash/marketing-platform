# 商家营销助手

面向本地商家的短视频营销助手，当前版本 **V1.5.5**。覆盖建店、商品资料维护、素材管理、对话式制作方案、提示词编辑、本机剪辑、字幕与配音、数字店员与数字主播，以及美团视频和门店屏幕的预览与导出。

## 快速开始

### 直接体验

无需安装即可打开构建好的双端页面：

- [电脑端](outputs/商家营销助手_简版方案与原型/PC端_商家营销助手.html)
- [手机端](outputs/商家营销助手_简版方案与原型/手机端_商家营销助手.html)

直接打开 HTML 可使用本机对话、素材编排和浏览器剪辑；语音转写、声音克隆、账号与云端同步需要本地试用服务。

### 启动 Windows 本地试用服务

需要 Python 3.12 或 3.13，并准备 FFmpeg、ffprobe 和中文字体。双击根目录下的 [启动试用版.bat](启动试用版.bat)，脚本会在应用目录创建独立的 Python 环境并安装依赖。启动后访问 <http://127.0.0.1:8767/>。

### 从源码运行

在 `本地商家素材制作/商家营销助手` 目录中执行：

```powershell
python -m pip install -r requirements.txt
python -X utf8 -B trial_server.py
```

首次运行可在本机初始化管理员，再从「我的账号 → 管理后台」生成邀请码。完整步骤、外部模型配置及单机 Docker Compose 部署见 [商家试用部署](本地商家素材制作/商家营销助手/商家试用部署.md)。

## 目录结构

| 路径 | 说明 |
| --- | --- |
| `work_1217/` | 可编辑的前端模块、样式、构建脚本和本机预览脚本 |
| `本地商家素材制作/商家营销助手/` | 试用服务、模型适配器、语音能力及服务端测试 |
| `outputs/商家营销助手_简版方案与原型/` | 构建后的电脑端、手机端单文件 HTML，也是后续打包使用的基线 |
| 根目录文档 | 版本说明、业务逻辑、验收记录和上线边界 |

## 重新构建

在仓库根目录执行：

```powershell
python -X utf8 -B work_1217/integrate-smart-video.py
python -X utf8 -B work_1217/package-merchant-mvp.py
```

## 开发验证

在 `本地商家素材制作/商家营销助手` 目录执行：

```powershell
python -B test_release_smoke.py
python -B test_cm_i2v.py
python -B test_video_plan.py
node test_frontend_contract.cjs
node test_p0_contract.cjs
node test_cinema_engine.cjs
node test_prompt_contract.cjs
```

这些测试使用隔离数据和模拟模型响应，不代表真实浏览器、手机、外部模型或实际发布流程已验收。

## 配置与版本管理

- [config.example.json](本地商家素材制作/商家营销助手/config.example.json) 是模型配置示例；真实凭据通过环境变量或本地 `trial.env` 提供，服务端运行配置位于本地 `trial-data/config.json`。
- 账号数据库、商家工作区、生成素材、本机密钥、Python 虚拟环境、日志、模型权重和备份不纳入 Git。对应规则见 [.gitignore](.gitignore)。
- 上线前请核对模型与素材授权、价格和活动信息，并完成目标环境及真实发布链路的验收。

## 进一步阅读

- [源码说明](源码说明.md)
- [V1.5.5 业务逻辑](商家营销助手_V1.5.5_业务逻辑.md)
- [V1.5.5 验收记录](商家营销助手_V1.5.5_验收记录.md)
- [真实模型联调与上线验收](V1.2真实模型联调与上线验收.md)
- [验收状态与待接接口](验收状态与待接接口.md)
