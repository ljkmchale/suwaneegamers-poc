@echo off
rem Daily Chronicle art drafts - run by the "SuwaneeGamers Chronicle Art"
rem scheduled task (as Larry, after the 10:34 Chronicle Sync). Drafts hero art
rem for new session chapters with Codex and publishes it when self-review and independent A2A
rem review both pass. Failed reviews retry automatically with backoff;
rem unverified artwork remains unpublished. No human review is required.
rem Logs to logs\chronicle-art.log at the repo root.
cd /d "%~dp0.."
if not exist "logs" mkdir "logs"
echo [%date% %time%] chronicle art starting >> "logs\chronicle-art.log"
node scripts\chronicle-art.mjs run >> "logs\chronicle-art.log" 2>&1
set "art_exit=%errorlevel%"
echo [%date% %time%] chronicle art finished (exit %art_exit%) >> "logs\chronicle-art.log"
exit /b %art_exit%
