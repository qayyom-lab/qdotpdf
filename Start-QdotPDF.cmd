@echo off
cd /d "%~dp0"
title QdotPDF Local
where node >nul 2>nul
if errorlevel 1 (
 echo Install Node.js, then run this launcher again.
 pause
 exit /b 1
)
echo Open http://127.0.0.1:8080. Keep this window open while using QdotPDF.
node serve.mjs
if errorlevel 1 pause