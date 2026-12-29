@echo off
chcp 65001 >nul
title Vacuum Center - senha nova
if not exist "%~dp0sistema\windows\redefinir-senha.ps1" (
  echo   Extraia o arquivo ZIP antes de usar.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0sistema\windows\redefinir-senha.ps1"
echo.
pause
