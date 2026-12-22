@echo off
REM Chay trang admin Phim3D tren Windows khong can Docker
cd /d "%~dp0"
if not exist .env (
  echo Chua co .env. Copy .env.example thanh .env roi dien.
  pause
  exit /b 1
)
if not exist .venv python -m venv .venv
call .venv\Scripts\activate
pip install -q -r requirements.txt
echo Mo trinh duyet: http://localhost:3002
uvicorn admin.main:app --host 127.0.0.1 --port 3002
pause
