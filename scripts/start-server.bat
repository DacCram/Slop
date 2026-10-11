@echo off
cd /d "C:\Users\pande\Documents\antigravity\zealous-hubble"
set "PATH=C:\Program Files\nodejs;%PATH%"

:: Check if port 5173 is already listening
netstat -ano | findstr 127.0.0.1:5173 | findstr LISTENING >nul 2>&1
if %ERRORLEVEL% equ 0 (
    exit /b 0
)

:: Start Vite dev server
npm.cmd run dev
