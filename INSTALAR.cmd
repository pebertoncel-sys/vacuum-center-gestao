@echo off
rem Instala o Vacuum Center Gestao neste computador (Windows 10/11).
title Vacuum Center - instalacao
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows\instalar.ps1"
pause
