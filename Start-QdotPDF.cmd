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
rem Takes the next free address when an older copy is still open, and then opens the browser.
node serve.mjs 8080 open
if errorlevel 1 pause
