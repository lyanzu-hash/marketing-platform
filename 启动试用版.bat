@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
cd /d "%~dp0"
set "APP="
if exist "trial_server.py" if exist "requirements.txt" set "APP=%CD%"
if not defined APP (
  for /r %%F in (trial_server.py) do if exist "%%~fF" if exist "%%~dpFrequirements.txt" if not defined APP set "APP=%%~dpF"
)
if not defined APP (
  echo Please place this launcher in the extracted merchant app folder.
  echo The folder must contain trial_server.py and requirements.txt, directly or below it.
  pause
  exit /b 1
)

rem Prefer CPython 3.13 when available, then the existing PATH Python, then 3.12.
set "PY="
where py >nul 2>nul
if not errorlevel 1 (
  py -3.13 -c "import sys; assert sys.version_info[:2] == (3,13)" >nul 2>nul
  if not errorlevel 1 set "PY=py -3.13"
)
if not defined PY (
  where python >nul 2>nul
  if not errorlevel 1 (
    python -c "import sys; assert sys.version_info[:2] in ((3,12),(3,13))" >nul 2>nul
    if not errorlevel 1 set "PY=python"
  )
)
if not defined PY (
  where py >nul 2>nul
  if not errorlevel 1 (
    py -3.12 -c "import sys; assert sys.version_info[:2] == (3,12)" >nul 2>nul
    if not errorlevel 1 set "PY=py -3.12"
  )
)
if not defined PY (
  echo Python 3.12 or 3.13 was not found. Install either version or add it to PATH.
  pause
  exit /b 1
)

cd /d "%APP%" || goto failed
echo Python detected:
%PY% --version
%PY% -c "import sys; print(sys.executable)"
set "MINOR="
for /f "delims=" %%V in ('%PY% -c "import sys; print(sys.version_info.minor)"') do set "MINOR=%%V"
if not defined MINOR goto failed
set "VENV=%CD%\.merchant-py3%MINOR%"
set "VPY=%VENV%\Scripts\python.exe"

rem Keep app dependencies separate from the user's Python projects.
if not exist "%VPY%" (
  echo Preparing the app's private Python environment...
  %PY% -m venv "%VENV%"
  if errorlevel 1 goto failed
)
"%VPY%" -c "import sys; assert sys.version_info[:2] == (3,%MINOR%)" >nul 2>nul
if errorlevel 1 (
  echo The local virtual environment is invalid.
  echo Rename the .merchant-py3%MINOR% folder and try again.
  goto failed
)

rem Verify the exact interpreter used by the server. Optional AI speech and media
rem dependencies are checked independently so a failed optional download can be retried.
"%VPY%" -c "from PIL import Image; import segno, numpy, websockets" >nul 2>nul
if errorlevel 1 (
  echo First run: installing application dependencies. This can take a few minutes.
  "%VPY%" -m pip install -r requirements.txt
  if errorlevel 1 goto coreonly
)
goto corecheck

:coreonly
echo A full install failed; trying just the required app components.
"%VPY%" -m pip install "Pillow>=10.0" "segno>=1.6,<2" "websockets>=14,<17" "numpy>=1.26,<3"
if errorlevel 1 goto failed

:corecheck
"%VPY%" -c "from PIL import Image; import segno, numpy, websockets" >nul 2>nul
if errorlevel 1 goto failed
"%VPY%" -c "import runtime; runtime.activate(); assert runtime.has_media_tools()" >nul 2>nul
if errorlevel 1 (
  echo Preparing FFmpeg for MP4 export...
  "%VPY%" -m pip install "ffmpeg-binaries==1.1.0; sys_platform == 'win32' and platform_machine == 'AMD64'"
  "%VPY%" -c "import runtime; runtime.activate(); assert runtime.has_media_tools()" >nul 2>nul
  if errorlevel 1 echo WARNING: FFmpeg is not ready. MP4 export may be unavailable until FFmpeg is installed.
)
"%VPY%" -c "import sherpa_onnx" >nul 2>nul
if errorlevel 1 (
  echo Preparing optional local speech dependency...
  "%VPY%" -m pip install "sherpa-onnx==2.0.4"
  if errorlevel 1 echo WARNING: Local speech can be configured later. The app can still start.
)
echo.
echo Local address: http://127.0.0.1:8767/
echo Keep this window open. Press Ctrl+C to stop.
if exist "trial-data\video-key.dpapi" if not defined TRIAL_ENABLE_AI set "TRIAL_ENABLE_AI=1"
"%VPY%" -B trial_server.py serve
if errorlevel 1 goto failed
pause
exit /b 0

:failed
echo The local app could not start. Please take a screenshot of the error above.
pause
exit /b 1
