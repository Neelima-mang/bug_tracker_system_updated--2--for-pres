@echo off
title AI SAMRAT - Bug Tracker System & Analytics Platform
echo ====================================================================
echo  STARTING BUG TRACKER SYSTEM & ANALYTICS PLATFORM
echo  Stack: Python Flask, SQLite, Pandas, Chart.js, Tailwind CSS
echo ====================================================================
echo.
python --version >nul 2>&1
if errorlevel 1 (
    echo Error: Python is not installed or not in PATH.
    pause
    exit /b
)
echo Starting application server at http://127.0.0.1:5000 ...
python app.py
pause
