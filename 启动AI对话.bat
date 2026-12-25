@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0本地商家素材制作\商家营销助手"
set "PY=.merchant-py312\Scripts\python.exe"
if not exist "%PY%" set "PY=python"
"%PY%" -X utf8 -B live_chat.py
if errorlevel 1 pause
