# Registers (or updates) the SuwaneeGamersVoiceWatchdog scheduled task.
#
# Run this ONCE, in an ELEVATED PowerShell. Task creation requires elevation on
# this box (same as the SuwaneeGamersVoiceStack task). The watchdog itself runs
# user-level and needs no elevation once registered.
#
#   Right-click PowerShell -> Run as administrator, then:
#   & "C:\Users\Larry McHale\Desktop\suwaneegamers-poc\scripts\install-voice-watchdog.ps1"

$ErrorActionPreference = "Stop"

if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw "This installer must be run from an elevated (Administrator) PowerShell."
}

$taskName = "SuwaneeGamersVoiceWatchdog"
$script   = "C:\Users\Larry McHale\Desktop\suwaneegamers-poc\scripts\watchdog-voice-stack.ps1"
if (-not (Test-Path $script)) { throw "Watchdog script not found: $script" }

# Launch through wscript + run-watchdog-hidden.vbs, NOT powershell.exe directly.
# powershell.exe is a console-subsystem app: even with -WindowStyle Hidden, a
# conhost window flashes on the desktop every 2-minute tick. wscript.exe is a GUI
# host, so nothing flashes. Do not "simplify" this back to powershell.exe.
$vbs = Join-Path (Split-Path -Parent $script) "run-watchdog-hidden.vbs"
if (-not (Test-Path $vbs)) { throw "Hidden launcher not found: $vbs" }
$action = New-ScheduledTaskAction -Execute "wscript.exe" -Argument "`"$vbs`""

# Runs as the interactive user (the voice stack needs Larry's session + GPU), no
# elevation, only while logged on -- matching SuwaneeGamersVoiceStack.
$principal = New-ScheduledTaskPrincipal -UserId "Larry McHale" -LogonType Interactive -RunLevel Limited

$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 5)

# Start with the session, then re-check every 2 minutes. 3650-day duration is the
# max the Task Scheduler XML accepts for "effectively indefinite" ([TimeSpan]::MaxValue overflows).
$tLogon  = New-ScheduledTaskTrigger -AtLogOn
$tRepeat = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
  -RepetitionInterval (New-TimeSpan -Minutes 2) -RepetitionDuration (New-TimeSpan -Days 3650)

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $tLogon, $tRepeat `
  -Principal $principal -Settings $settings -Force `
  -Description "Self-healing watchdog for the Myra voice stack. Every 2 min checks LiveKit, Speaches, Parakeet, and the agent worker process; if any is down (or the worker is hung/unregistered) it triggers the idempotent SuwaneeGamersVoiceStack task to relaunch only what is missing. Logs to %LOCALAPPDATA%\SuwaneeGamers\logs\watchdog.log." | Out-Null

# On-demand ELEVATED helper that frees port 8081 when a stale worker started from
# an elevated shell holds it. No triggers: the user-level watchdog starts it with
# Start-ScheduledTask (no UAC prompt, since the task is pre-registered here). It
# only ever kills a python process whose command line is the Myra worker.
$freeScript = "C:\Users\Larry McHale\Desktop\suwaneegamers-poc\scripts\free-voice-agent-port.ps1"
if (-not (Test-Path $freeScript)) { throw "Helper script not found: $freeScript" }
$freeAction = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$freeScript`""
$freePrincipal = New-ScheduledTaskPrincipal -UserId "Larry McHale" -LogonType Interactive -RunLevel Highest
$freeSettings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 2)
Register-ScheduledTask -TaskName "SuwaneeGamersFreeAgentPort" -Action $freeAction `
  -Principal $freePrincipal -Settings $freeSettings -Force `
  -Description "On-demand, elevated: kills a stale Myra worker holding port 8081 (triggered by the voice watchdog)." | Out-Null
Write-Host "Registered 'SuwaneeGamersFreeAgentPort'." -ForegroundColor Green

# On-demand ELEVATED helper that stops livekit-server so the stack task relaunches it
# with fresh interface IPs after this PC's DHCP address changes.
$lkScript = "C:\Users\Larry McHale\Desktop\suwaneegamers-poc\scripts\restart-livekit-elevated.ps1"
if (-not (Test-Path $lkScript)) { throw "Helper script not found: $lkScript" }
$lkAction = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$lkScript`""
Register-ScheduledTask -TaskName "SuwaneeGamersRestartLiveKit" -Action $lkAction `
  -Principal $freePrincipal -Settings $freeSettings -Force `
  -Description "On-demand, elevated: stops livekit-server after a LAN IP change (triggered by the voice watchdog)." | Out-Null
Write-Host "Registered 'SuwaneeGamersRestartLiveKit'." -ForegroundColor Green

Start-ScheduledTask -TaskName $taskName
Start-Sleep -Seconds 3
Write-Host "Registered and started '$taskName'." -ForegroundColor Green
Get-ScheduledTask -TaskName $taskName | Select-Object TaskName, State | Format-Table -AutoSize
Get-ScheduledTaskInfo -TaskName $taskName | Select-Object LastRunTime, LastTaskResult, NextRunTime | Format-List
Write-Host "Watchdog log: $env:LOCALAPPDATA\SuwaneeGamers\logs\watchdog.log"
