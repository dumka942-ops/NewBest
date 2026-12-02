@echo off
chcp 65001 >nul
cd /d "%~dp0"
title NewBest - ИИ без обучения

set "PY="
where py >nul 2>nul && set "PY=py"
if not defined PY (
  where python >nul 2>nul && set "PY=python"
)

if not defined PY (
  echo.
  echo   Python не найден.
  echo   Поставь Python 3 с python.org или просто открой index.html —
  echo   тогда заработает встроенное демо и перетаскивание .txt в окно.
  echo.
  pause
  exit /b 1
)

%PY% server.py
echo.
echo   Сервер остановлен.
pause
