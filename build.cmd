@echo off
echo Minecraft Local Control App build
node --version
call npm --version
call npm install
if errorlevel 1 pause && exit /b 1
call npm run typecheck
if errorlevel 1 pause && exit /b 1
call npm run build
if errorlevel 1 pause && exit /b 1
call npm run dist
if errorlevel 1 pause && exit /b 1
echo Done
pause
