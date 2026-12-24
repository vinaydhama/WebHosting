@echo off
setlocal
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 goto python
py -3 ServeManagerPortal.py %*
goto finish
:python
where python >nul 2>nul
if errorlevel 1 (
  echo Python 3.10 or later is required. Install Python and add it to PATH.
  goto finish
)
python ServeManagerPortal.py %*
:finish
pause