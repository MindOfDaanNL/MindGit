@echo off
REM MindGit Agent - Windows Installer
REM Run as Administrator for system-wide install, or without for user install

setlocal enabledelayedexpansion

echo ╔══════════════════════════════════════════╗
echo ║     MindGit Agent - Windows Installer    ║
echo ╚══════════════════════════════════════════╝
echo.

REM Check for Node.js
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Node.js is not installed or not in PATH.
    echo Please install Node.js 18+ from https://nodejs.org/
    pause
    exit /b 1
)

for /f "tokens=2 delims=v" %%a in ('node --version') do set NODE_VERSION=%%a
for /f "tokens=1 delims=." %%a in ("%NODE_VERSION%") do set NODE_MAJOR=%%a
if %NODE_MAJOR% lss 18 (
    echo [ERROR] Node.js 18+ required. Current version: %NODE_VERSION%
    pause
    exit /b 1
)
echo [OK] Node.js %NODE_VERSION% found

REM Check for Git
where git >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Git is not installed or not in PATH.
    echo Please install Git from https://git-scm.com/
    pause
    exit /b 1
)
echo [OK] Git found

REM Determine install location
set "INSTALL_DIR=%LOCALAPPDATA%\MindGitAgent"
if "%~1"=="--system" (
    if not "%USERDOMAIN%"=="%COMPUTERNAME%" (
        echo [INFO] System-wide install requested but not running as admin.
        echo Re-run as Administrator for system-wide install.
        pause
        exit /b 1
    )
    set "INSTALL_DIR=%PROGRAMFILES%\MindGitAgent"
)

echo [INFO] Installing to: %INSTALL_DIR%

REM Create install directory
if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"

REM Copy agent files
echo [INFO] Copying files...
xcopy /E /I /Y /Q "%~dp0..\*" "%INSTALL_DIR%\" >nul
if %errorlevel% neq 0 (
    echo [ERROR] Failed to copy files
    pause
    exit /b 1
)

REM Install npm dependencies
echo [INFO] Installing dependencies...
cd /d "%INSTALL_DIR%"
npm ci --production >nul 2>&1
if %errorlevel% neq 0 (
    echo [WARN] npm ci failed, trying npm install...
    npm install --production >nul 2>&1
    if %errorlevel% neq 0 (
        echo [ERROR] Failed to install dependencies
        pause
        exit /b 1
    )
)
echo [OK] Dependencies installed

REM Create .env template
if not exist "%INSTALL_DIR%\.env" (
    echo [INFO] Creating .env template...
    echo COORDINATOR_URL=http://your-coordinator:3050 > "%INSTALL_DIR%\.env"
    echo NODE_KEY=your-node-key-from-dashboard >> "%INSTALL_DIR%\.env"
    echo GIT_TIMEOUT=15000 >> "%INSTALL_DIR%\.env"
    echo GIT_LONG_TIMEOUT=30000 >> "%INSTALL_DIR%\.env"
)

REM Install as Windows Service (using nssm if available, otherwise scheduled task)
echo.
echo [INFO] Choose installation type:
echo   1) Windows Service (requires nssm - recommended for servers)
echo   2) Scheduled Task at logon (works everywhere)
echo   3) Manual start only
set /p CHOICE="Select [1-3]: "

if "%CHOICE%"=="1" (
    where nssm >nul 2>nul
    if %errorlevel% neq 0 (
        echo [WARN] nssm not found. Download from https://nssm.cc/
        echo Falling back to Scheduled Task...
        goto :SCHEDULED_TASK
    )
    echo [INFO] Installing as Windows Service...
    nssm install MindGitAgent "%INSTALL_DIR%\index.js" >nul 2>&1
    nssm set MindGitAgent AppDirectory "%INSTALL_DIR%" >nul 2>&1
    nssm set MindGitAgent AppEnvironmentExtra COORDINATOR_URL=%COORDINATOR_URL% NODE_KEY=%NODE_KEY% >nul 2>&1
    nssm set MindGitAgent Start SERVICE_AUTO_START >nul 2>&1
    nssm set MindGitAgent Description "MindGit Distributed Repository Sync Agent" >nul 2>&1
    echo [OK] Service installed. Start with: net start MindGitAgent
    goto :DONE
)

:SCHEDULED_TASK
if "%CHOICE%"=="2" (
    echo [INFO] Creating scheduled task at logon...
    schtasks /create /tn "MindGitAgent" /tr "\"%INSTALL_DIR%\index.js\"" /sc ONLOGON /rl HIGHEST /f >nul 2>&1
    if %errorlevel% equ 0 (
        echo [OK] Scheduled task created. Agent will start at next logon.
    ) else (
        echo [WARN] Could not create scheduled task (may need admin rights)
    )
    goto :DONE
)

:DONE
echo.
echo ╔══════════════════════════════════════════╗
echo ║     Installation Complete!               ║
echo ╚══════════════════════════════════════════╝
echo.
echo Next steps:
echo 1. Edit %INSTALL_DIR%\.env with your coordinator URL and node key
echo 2. Get the node key from the MindGit dashboard (Nodes > Add Node)
echo 3. Start the agent:
if "%CHOICE%"=="1" echo    net start MindGitAgent
if "%CHOICE%"=="2" echo    (will auto-start at logon, or run manually)
if "%CHOICE%"=="3" echo    cd /d "%INSTALL_DIR%" ^&^& node index.js
echo.
pause