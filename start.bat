@echo off
rem FG Notes: start the local server and open the app
start "FG Notes server" /min powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1"
