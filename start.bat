@echo off
setlocal
cd /d "%~dp0"

echo ========================================================
echo   Chess AI Game Review - Local Server Launcher
echo ========================================================

REM [LAN Access for Phone / Tablet on same Wi-Fi]:
REM Change HOST=127.0.0.1 below to HOST=0.0.0.0
REM Then open http://<Your-PC-LAN-IP>:8000 on your tablet/phone.
set HOST=127.0.0.1
set PORT=8000

if exist ".venv\Scripts\python.exe" (
    set "PY_CMD=.venv\Scripts\python.exe"
) else (
    where python >nul 2>nul
    if not errorlevel 1 (
        set "PY_CMD=python"
    ) else (
        set "PY_CMD=py"
    )
)

if not exist "engine\stockfish.exe" (
    echo [WARNING] engine\stockfish.exe not found! Please place stockfish.exe in engine\ folder.
    echo.
)

REM Reuse a running local review server on a second shortcut launch.
"%PY_CMD%" -c "import json,urllib.request,sys; data=json.load(urllib.request.urlopen('http://127.0.0.1:%PORT%/api/health',timeout=1)); sys.exit(0 if 'engine' in data and 'saved_reviews_count' in data else 1)" 2>nul
if not errorlevel 1 (
    start "" "http://127.0.0.1:%PORT%"
    exit /b 0
)

echo Starting FastAPI server on http://127.0.0.1:%PORT% ...
echo Keep this window open while reviewing games. Press Ctrl+C to stop.
echo.
start "" cmd /c "timeout /t 2 /nobreak >nul & start "" http://127.0.0.1:%PORT%"
"%PY_CMD%" -m uvicorn server:app --host %HOST% --port %PORT%

pause
