@echo off
setlocal
title AiHoneyGallery - Uninstall
set "APP=%~dp0"
cd /d "%TEMP%" || exit /b 1
set "PY=py -3"
%PY% -c "import sys; assert sys.version_info >= (3,9)" >nul 2>nul
if errorlevel 1 set "PY=python"
(
 %PY% -B "%APP%maintenance.py" Uninstall
 if errorlevel 1 pause
 exit /b
)
