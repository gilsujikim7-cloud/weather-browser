@echo off
chcp 65001 > nul
echo Starting WeatherNav Backend Server on http://localhost:8080/ ...
start "" http://localhost:8080/
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0backend\server.ps1" -Port 8080
pause
