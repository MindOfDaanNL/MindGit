@echo off
REM MindGit Agent - Windows Installer
REM Run as Administrator for system-wide install, or without for user install
REM
REM Usage:
REM   install-windows.bat [--system|--user] [--dir=PATH] [--coordinator=URL] [--node-key=KEY]
REM
REM The script works in two scenarios:
REM   1) Full agent map present (%~dp0..\index.js exists)  -> files are copied locally.
REM   2) Standalone script only (downloaded from your coordinator) -> the agent
REM      package (mindgit-agent.tar.gz) is downloaded from COORDINATOR_URL.
REM      Requires Windows 10 1803+ (built-in tar.exe + curl.exe).

setlocal enabledelayedexpansion

echo.
echo   MindGit Agent - Windows Installer
echo.

REM ---------------- Parse arguments ----------------
set "COORDINATOR_URL="
set "NODE_KEY="
set "CUSTOM_DIR="
set "SYSTEM_INSTALL=false"

:PARSE_ARGS
if "%~1"=="" goto :ARGS_DONE
if /i "%~1"=="--system" set "SYSTEM_INSTALL=true"
if /i "%~1"=="--user" set "SYSTEM_INSTALL=false"
if /i "%~1"=="--help" (
    echo Usage: install-windows.bat [options]
    echo.
    echo Options:
    echo   --system           Install system-wide (requires Administrator)
    echo   --user             Install for current user (default)
    echo   --dir=PATH         Custom install directory
    echo   --coordinator=URL  Coordinator URL (e.g. http://server:3050)
    echo   --node-key=KEY     Node key from dashboard (Nodes ^> Add Node)
    echo   --help             Show this help
    exit /b 0
)
set "_arg=%~1"
if /i "!_arg:~0,14!"=="--coordinator=" set "COORDINATOR_URL=!_arg:~14!"
if /i "!_arg:~0,10!"=="--node-key=" set "NODE_KEY=!_arg:~10!"
if /i "!_arg:~0,6!"=="--dir=" set "CUSTOM_DIR=!_arg:~6!"
shift
goto :PARSE_ARGS
:ARGS_DONE

REM Strip trailing slash from coordinator URL
if defined COORDINATOR_URL (
    if "!COORDINATOR_URL:~-1!"=="/" set "COORDINATOR_URL=!COORDINATOR_URL:~0,-1!"
)

REM ---------------- Prerequisites ----------------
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

where git >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Git is not installed or not in PATH.
    echo Please install Git from https://git-scm.com/
    pause
    exit /b 1
)
echo [OK] Git found

REM ---------------- Determine install location ----------------
if defined CUSTOM_DIR (
    set "INSTALL_DIR=%CUSTOM_DIR%"
) else (
    set "INSTALL_DIR=%LOCALAPPDATA%\MindGitAgent"
    if "%SYSTEM_INSTALL%"=="true" (
        net session >nul 2>nul
        if %errorlevel% neq 0 (
            echo [ERROR] System-wide install requested but not running as Administrator.
            echo Right-click this file and choose "Run as administrator".
            pause
            exit /b 1
        )
        set "INSTALL_DIR=%PROGRAMFILES%\MindGitAgent"
    )
)

echo [INFO] Installing to: %INSTALL_DIR%

REM ---------------- Create install directory ----------------
if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"

REM ---------------- Get the agent files ----------------
REM Scenario 1: full agent map next to this script -> copy locally
set "LOCAL_AGENT_INDEX=%~dp0..\index.js"
if exist "%LOCAL_AGENT_INDEX%" (
    echo [INFO] Copying agent files from "%~dp0.."
    xcopy /E /I /Y /Q "%~dp0..\*" "%INSTALL_DIR%\" >nul
    if %errorlevel% neq 0 (
        echo [ERROR] Failed to copy files
        pause
        exit /b 1
    )
    goto :HAVE_AGENT
)

REM Scenario 2: standalone script -> download the agent package
if not defined COORDINATOR_URL (
    echo [ERROR] Local agent files not found next to this script and no coordinator URL given.
    echo.
    echo Either:
    echo   - Run this script from the agent\scripts folder of the full project, or
    echo   - Pass the URL of your MindGit server:
    echo       install-windows.bat --coordinator=http://JOUW-SERVER:3000
    pause
    exit /b 1
)

set "TGZ=%TEMP%\mindgit-agent.tar.gz"
if exist "%TGZ%" del /q "%TGZ%"

echo [INFO] Downloading agent package from %COORDINATOR_URL%/agent/download ...
where curl >nul 2>nul
if %errorlevel% equ 0 (
    curl -fsSL "%COORDINATOR_URL%/agent/download" -o "%TGZ%"
) else (
    REM Fallback for older Windows without curl.exe
    powershell -NoProfile -ExecutionPolicy Bypass -Command "(New-Object System.Net.WebClient).DownloadFile('%COORDINATOR_URL%/agent/download','%TGZ%')"
)
if not exist "%TGZ%" (
    echo [ERROR] Failed to download the agent package.
    echo Check that %COORDINATOR_URL% is reachable and that the server is running.
    pause
    exit /b 1
)
echo [OK] Downloaded (%TGZ%)

echo [INFO] Extracting agent package...
REM Forward-slashes so the built-in tar.exe (bsdtar) treats the paths as local.
tar -xzf "%TGZ:\=/%" -C "%INSTALL_DIR:\=/%"
if %errorlevel% neq 0 (
    echo [ERROR] Failed to extract the agent package. Windows 10 1803+ required.
    pause
    exit /b 1
)
del /q "%TGZ%" >nul 2>&1
echo [OK] Agent extracted

:HAVE_AGENT

REM ---------------- Install npm dependencies ----------------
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

REM ---------------- Create .env template ----------------
if not exist "%INSTALL_DIR%\.env" (
    echo [INFO] Creating .env template...
    > "%INSTALL_DIR%\.env" echo # MindGit Agent Configuration
    >> "%INSTALL_DIR%\.env" echo # Get these values from the MindGit dashboard (Nodes ^> Add Node)
    >> "%INSTALL_DIR%\.env" echo.
    if defined COORDINATOR_URL (
        >> "%INSTALL_DIR%\.env" echo COORDINATOR_URL=%COORDINATOR_URL%
    ) else (
        >> "%INSTALL_DIR%\.env" echo COORDINATOR_URL=http://your-coordinator:3050
    )
    if defined NODE_KEY (
        >> "%INSTALL_DIR%\.env" echo NODE_KEY=%NODE_KEY%
    ) else (
        >> "%INSTALL_DIR%\.env" echo NODE_KEY=your-node-key-from-dashboard
    )
    >> "%INSTALL_DIR%\.env" echo.
    >> "%INSTALL_DIR%\.env" echo # Optional: Git timeouts ^(milliseconds^)
    >> "%INSTALL_DIR%\.env" echo GIT_TIMEOUT=15000
    >> "%INSTALL_DIR%\.env" echo GIT_LONG_TIMEOUT=30000
    >> "%INSTALL_DIR%\.env" echo.
    >> "%INSTALL_DIR%\.env" echo # Optional: Log level ^(debug, info, warn, error^)
    >> "%INSTALL_DIR%\.env" echo LOG_LEVEL=info
    echo [OK] .env template created at %INSTALL_DIR%\.env
)

REM ---------------- Read values from .env (for service config) ----------------
for /f "usebackq tokens=1,* delims==" %%a in ("%INSTALL_DIR%\.env") do (
    if /i "%%a"=="COORDINATOR_URL" if not defined COORDINATOR_URL set "COORDINATOR_URL=%%b"
    if /i "%%a"=="NODE_KEY" if not defined NODE_KEY set "NODE_KEY=%%b"
)

REM ---------------- Start helper for auto-start ----------------
REM The agent loads .env itself (agent/index.js), so this helper only needs
REM to run node from the install directory.
if not exist "%INSTALL_DIR%\start-agent.bat" (
    > "%INSTALL_DIR%\start-agent.bat" echo @echo off
    >> "%INSTALL_DIR%\start-agent.bat" echo cd /d "%%~dp0"
    >> "%INSTALL_DIR%\start-agent.bat" echo node index.js
)

REM ---------------- Choose installation type ----------------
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
    for /f "delims=" %%i in ('where node') do set "NODE_EXE=%%i"
    if not defined NODE_EXE set "NODE_EXE=node"
    nssm install MindGitAgent "!NODE_EXE!" "%INSTALL_DIR%\index.js" >nul 2>&1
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
    schtasks /create /tn "MindGitAgent" /tr "\"%INSTALL_DIR%\start-agent.bat\"" /sc ONLOGON /rl HIGHEST /f >nul 2>&1
    if %errorlevel% equ 0 (
        echo [OK] Scheduled task created. Agent will start at next logon.
    ) else (
        echo [WARN] Could not create scheduled task (may need admin rights)
    )
    goto :DONE
)

:DONE
echo.
echo   Installation Complete!
echo.
echo Next steps:
echo 1. Edit %INSTALL_DIR%\.env with your coordinator URL and node key
echo 2. Get the node key from the MindGit dashboard (Nodes ^> Add Node)
echo 3. Start the agent:
if "%CHOICE%"=="1" echo    net start MindGitAgent
if "%CHOICE%"=="2" echo    (will auto-start at logon, or run: "%INSTALL_DIR%\start-agent.bat")
if "%CHOICE%"=="3" echo    "%INSTALL_DIR%\start-agent.bat"  (or: cd /d "%INSTALL_DIR%" ^&^& node index.js)
echo.
pause