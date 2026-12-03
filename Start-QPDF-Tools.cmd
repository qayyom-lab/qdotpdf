@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
    echo Install Node.js, then run this launcher again.
    pause
    exit /b 1
)
echo Open http://127.0.0.1:8080 in your browser. Keep this window open while using QdotPDF.com.
node serve.mjs
if errorlevel 1 pause
