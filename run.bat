@echo off
setlocal

rem Launch TextBasedRPGDemo in Windows Terminal when available,
rem falling back to the current console otherwise.
rem Keep run.bat next to TextBasedRPGDemo.jar, or in the repo root
rem after building with: gradlew.bat jar
rem Extra arguments are passed through, e.g.: run.bat --seed 42

set "GAME_DIR=%~dp0"
set "GAME_JAR=%GAME_DIR%TextBasedRPGDemo.jar"
if not exist "%GAME_JAR%" set "GAME_JAR=%GAME_DIR%build\libs\TextBasedRPGDemo.jar"
if not exist "%GAME_JAR%" set "GAME_JAR=%GAME_DIR%lib\TextBasedRPGDemo.jar"

if not exist "%GAME_JAR%" (
    echo Could not find TextBasedRPGDemo.jar next to run.bat,
    echo in build\libs\, or in lib\.
    echo Put run.bat in the same folder as the jar, or build it
    echo first with: gradlew.bat jar
    pause
    exit /b 1
)

where java >nul 2>nul
if errorlevel 1 (
    echo Java was not found on your PATH.
    echo TextBasedRPGDemo needs Java 17 or newer:
    echo https://adoptium.net/temurin/releases/?version=17
    pause
    exit /b 1
)

rem Already inside Windows Terminal: just run here.
if defined WT_SESSION goto :run_here

where wt.exe >nul 2>nul
if not errorlevel 1 (
    start "" wt.exe -d "%GAME_DIR:~0,-1%" cmd.exe /k java -jar "%GAME_JAR%" %*
    exit /b 0
)

:run_here
cd /d "%GAME_DIR%"
java -jar "%GAME_JAR%" %*
set "EXIT_CODE=%ERRORLEVEL%"
if not defined WT_SESSION (
    echo.
    pause
)
exit /b %EXIT_CODE%
