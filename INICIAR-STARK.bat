@echo off
rem Doble clic para arrancar STARK en Windows.
rem Usa Python si esta instalado; si no, un servidor de PowerShell que trae Windows.
rem Abre el operador en Edge (viene con Windows) cuando el servidor ya esta listo.
chcp 65001 >nul
title STARK
cd /d "%~dp0"

set PUERTO=8000
if not "%~1"=="" set PUERTO=%~1
set URL=http://localhost:%PUERTO%/aplicacion/operador.html

echo.
echo  STARK
echo  -----
echo  Iniciando el servidor en %URL%
echo  Para apagarlo, cierra esta ventana.
echo.

rem Python de verdad (el acceso directo de la Microsoft Store falla con --version).
set PY=
py -3 --version >nul 2>&1 && set PY=py -3
if not defined PY python --version >nul 2>&1 && set PY=python

rem Abre el navegador 2 segundos despues, en segundo plano.
if not defined STARK_SIN_NAVEGADOR start "" /min powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; try { Start-Process msedge -ArgumentList '%URL%' -ErrorAction Stop } catch { Start-Process '%URL%' }"

if defined PY (
  %PY% servidor.py %PUERTO%
) else (
  echo  No encontre Python: uso el servidor de PowerShell.
  powershell -NoProfile -ExecutionPolicy Bypass -File "herramientas\servidor.ps1" -Puerto %PUERTO%
)

echo.
echo  El servidor se detuvo. Si hubo un error, esta escrito arriba.
pause
