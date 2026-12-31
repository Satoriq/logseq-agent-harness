@echo off
setlocal DisableDelayedExpansion
title Logseq AI Orchestrator
set "RESULT=%~dp0..\orchestrator\setup-result.txt"
set "PS5=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
set "PS7=%ProgramFiles%\PowerShell\7\pwsh.exe"
set "STYLE=-WindowStyle Hidden"
set "EXPECTED=pending"
if "%LOGSEQ_AI_TERMINAL%"=="1" (
  set "STYLE="
  set "EXPECTED=pending-terminal"
  if exist "%PS7%" goto modern
)
if exist "%PS5%" (
  "%PS5%" -NoProfile -NonInteractive -ExecutionPolicy Bypass %STYLE% -File "%~dp0run-in-background.ps1" %1
  if not errorlevel 1 exit /b 0
  %SystemRoot%\System32\findstr.exe /x /c:"%EXPECTED%" "%RESULT%" >nul || goto failed
)
:modern
if exist "%PS7%" (
  "%PS7%" -NoProfile -NonInteractive -ExecutionPolicy Bypass %STYLE% -File "%~dp0run-in-background.ps1" %1
  if not errorlevel 1 exit /b 0
)
rem When PowerShell is unavailable, use an installed Node directly.
%SystemRoot%\System32\findstr.exe /x /c:"%EXPECTED%" "%RESULT%" >nul || goto failed
if not exist "%ProgramFiles%\nodejs\node.exe" goto failed
set "OPERATION=agent %1"
if "%1"=="start" set "OPERATION=session"
>"%RESULT%" echo started
"%ProgramFiles%\nodejs\node.exe" "%~dp0..\orchestrator\bin\logseq-ai-orchestrator.ts" %OPERATION%
if errorlevel 1 goto failed
>"%RESULT%" echo ok
exit /b 0
:failed
>"%RESULT%" echo failed
if "%LOGSEQ_AI_TERMINAL%"=="1" (
  echo Setup failed. See the Orchestrator settings in Logseq.
  if not defined CI pause
)
exit /b 1
