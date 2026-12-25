@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -File "%~dp0lan.ps1" -Stop
if errorlevel 1 pause
