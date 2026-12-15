@echo off
cd /d "%~dp0"
if not exist .env (
  echo Missing .env file. Copy .env.example to .env and fill in the two values first.
  pause
  exit /b 1
)
call npm install
call npm run dev
pause
