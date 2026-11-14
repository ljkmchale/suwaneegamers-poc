# Frees the LiveKit voice-agent HTTP port (8081) when a STALE Myra worker holds it.
#
# Runs ELEVATED via the on-demand scheduled task SuwaneeGamersFreeAgentPort
# (registered by install-voice-watchdog.ps1). The user-level watchdog triggers it
# with Start-ScheduledTask when it finds 8081 held by a process it cannot kill --
# typically a leftover worker that was started from an elevated shell. A plain
# Stop-Process on such a process fails with "Access is denied".
#
# Safety: only kills the 8081 listener if it is a python process whose command
# line is the Myra worker (schedule_agent.agent / livekit.agents). Anything else
# is left alone and logged.

$ErrorActionPreference = "Stop"
$port = 8081

$logRoot = Join-Path $env:LOCALAPPDATA "SuwaneeGamers\logs"
# When run as the interactive user via the task, LOCALAPPDATA is Larry's. Fall back
# to his profile if the task ever runs under a different account.
if (-not (Test-Path $logRoot)) { $logRoot = "C:\Users\Larry McHale\AppData\Local\SuwaneeGamers\logs" }
$logPath = Join-Path $logRoot "watchdog.log"

function Write-Log([string]$level, [hashtable]$fields) {
  $rec = [ordered]@{ ts = (Get-Date).ToString("o"); level = $level; source = "free-voice-agent-port" }
  foreach ($k in $fields.Keys) { $rec[$k] = $fields[$k] }
  ($rec | ConvertTo-Json -Compress -Depth 5) | Add-Content -LiteralPath $logPath -Encoding utf8
}

$owners = @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue |
  Select-Object -ExpandProperty OwningProcess -Unique)

if ($owners.Count -eq 0) {
  Write-Log "INFO" @{ event = "port_already_free"; port = $port }
  return
}

foreach ($ownerPid in $owners) {
  $p = Get-CimInstance Win32_Process -Filter "ProcessId=$ownerPid" -ErrorAction SilentlyContinue
  $cmd = if ($p) { [string]$p.CommandLine } else { "" }
  if ($p -and $p.Name -match "^python" -and $cmd -match "schedule_agent\.agent|livekit\.agents") {
    # Kill the whole tree so no orphaned job subprocess keeps a LiveKit session alive.
    & taskkill.exe /PID $ownerPid /T /F | Out-Null
    Write-Log "WARN" @{ event = "stale_worker_killed"; port = $port; pid = $ownerPid }
  } else {
    Write-Log "ERROR" @{ event = "port_held_by_unknown_process"; port = $port; pid = $ownerPid;
      name = if ($p) { $p.Name } else { $null }; cmd = $cmd.Substring(0, [Math]::Min(200, $cmd.Length)) }
  }
}
