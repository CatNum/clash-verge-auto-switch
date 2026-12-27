@echo off
setlocal
cd /d "%~dp0service" || exit /b 1
go test ./... || exit /b 1
set CGO_ENABLED=0
go build -buildvcs=false -trimpath -ldflags="-s -w -H=windowsgui" -o "..\Clash-Verge-Auto-Switch.exe" . || exit /b 1
echo Built Clash-Verge-Auto-Switch.exe
