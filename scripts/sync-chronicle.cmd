@echo off
rem Daily chronicle sync - run by the "SuwaneeGamers Chronicle Sync" scheduled
rem task. Pulls the configured player-notes Google Docs and rebuilds
rem their Living Chronicles. Each campaign's session-images.json is preserved.
rem Logs to logs\sync-chronicle.log at the repo root.
cd /d "%~dp0.."
if not exist "logs" mkdir "logs"
echo [%date% %time%] chronicle sync starting >> "logs\sync-chronicle.log"
node scripts\sync-chronicle.mjs >> "logs\sync-chronicle.log" 2>&1
set "sync_exit=%errorlevel%"
echo [%date% %time%] chronicle sync finished (exit %sync_exit%) >> "logs\sync-chronicle.log"
exit /b %sync_exit%
