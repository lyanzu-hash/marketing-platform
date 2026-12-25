@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0本地商家素材制作\商家营销助手"
".merchant-py312\Scripts\pythonw.exe" -X utf8 -B image_key_setup.py
