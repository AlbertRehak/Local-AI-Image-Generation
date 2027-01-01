@echo off
setlocal
cd /d "%~dp0"
title AiHoneyGallery 2.2.3-test
set "PY=py -3"
%PY% -c "import sys; assert sys.version_info >= (3,9)" >nul 2>nul
if errorlevel 1 set "PY=python"
%PY% -c "import sys; assert sys.version_info >= (3,9)" >nul 2>nul
if errorlevel 1 (
 echo Python 3.9 or later is required. Python 3.12 is recommended.
 goto failed
)
if /i "%~1"=="--storage" (
 %PY% storage.py
 pause
 exit /b
)
set "PYTHONPATH=%CD%\.gallery-packages"
%PY% -c "import PIL; assert int(PIL.__version__.split(chr(46))[0]) >= 10" >nul 2>nul
if errorlevel 1 (
 echo Setting up Pillow for thumbnails in this folder...
 %PY% -m pip install --no-cache-dir --disable-pip-version-check --only-binary=:all: --target ".gallery-packages" --upgrade "Pillow>=10"
 if errorlevel 1 goto failed
)
%PY% -c "import shutil; assert shutil.which('ffmpeg')" >nul 2>nul
if errorlevel 1 (
 %PY% -c "import imageio_ffmpeg" >nul 2>nul
 if errorlevel 1 if not exist ".skip-video-install" (
  echo Setting up optional video thumbnails...
  %PY% -m pip install --no-cache-dir --disable-pip-version-check --only-binary=:all: --target ".gallery-packages" --upgrade imageio-ffmpeg
  if errorlevel 1 echo Video previews unavailable. Delete this file to retry. > ".skip-video-install"
 )
)
%PY% -u gallery_server.py %*
if errorlevel 1 goto failed
exit /b
:failed
echo Gallery could not start. See the message above.
pause
exit /b 1
