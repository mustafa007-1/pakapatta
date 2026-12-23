@echo off
cd /d "%~dp0"
where python >nul 2>nul || (echo Install Python from python.org first. & pause & exit /b 1)
where npm >nul 2>nul || (echo Install Node.js from nodejs.org first. & pause & exit /b 1)
python -m pipeline.build || (pause & exit /b 1)
cd web
if not exist node_modules call npm ci || (pause & exit /b 1)
call npm run dev -- --open
pause
