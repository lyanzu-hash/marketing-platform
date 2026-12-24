@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0..\work_1217" || goto missing
if not exist preview-merchant.py goto missing
echo 商家营销助手 · 对话与语音预览
echo 电脑 http://127.0.0.1:8788/
echo 手机布局 http://127.0.0.1:8789/
echo 使用期间请保持此窗口打开。
where python >nul 2>nul
if errorlevel 1 (
  py -3.12 -B -X utf8 preview-merchant.py --open
) else (
  python -B -X utf8 preview-merchant.py --open
)
if errorlevel 1 pause
exit /b
:missing
echo 请将本启动文件保留在原项目的 outputs 目录。
pause
exit /b 1
