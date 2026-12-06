@echo off
cd /d "%~dp0"
title QdotPDF Local
rem Uses Node.js if it is installed, otherwise the PowerShell built into Windows.
where node >nul 2>nul
if not errorlevel 1 goto node
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1"
if errorlevel 1 pause
exit /b
:node
echo QdotPDF is running at http://127.0.0.1:8080/ (Node.js). Keep this window open while using QdotPDF.
start "" "http://127.0.0.1:8080/"
node serve.mjs
if errorlevel 1 pause
