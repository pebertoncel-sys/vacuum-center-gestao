@echo off
chcp 65001 >nul
title Vacuum Center - instalacao
if not exist "%~dp0sistema\windows\instalar.ps1" (
  echo.
  echo   Primeiro EXTRAIA o arquivo ZIP:
  echo   clique com o botao direito no ZIP, escolha "Extrair Tudo..." e depois
  echo   de dois cliques no INSTALAR.cmd que estiver dentro da pasta extraida.
  echo.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0sistema\windows\instalar.ps1"
echo.
pause
