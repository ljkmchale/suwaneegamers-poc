# Stops livekit-server.exe so the idempotent voice-stack task can relaunch it.
#
# Runs ELEVATED via the on-demand scheduled task SuwaneeGamersRestartLiveKit
# (registered by install-voice-watchdog.ps1). The user-level watchdog starts it
# when this PC's LAN address changed after LiveKit started: LiveKit reads its
# interface IPs only at startup, so it keeps advertising the old LAN address and
# LAN clients fail ICE ("could not establish pc connection"). livekit-server can
# be an elevated process, which a plain Stop-Process cannot kill.
#
# It only stops livekit-server.exe; the relaunch is the watchdog's job.

$ErrorActionPreference = "Stop"

$logRoot = "C:\Users\Larry McHale\AppData\Local\SuwaneeGamers\logs"
$logPath = Join-Path $logRoot "watchdog.log"

function Write-Log([string]$level, [hashtable]$fields) {
  $rec = [ordered]@{ ts = (Get-Date).ToString("o"); level = $level; source = "restart-livekit-elevated" }
  foreach ($k in $fields.Keys) { $rec[$k] = $fields[$k] }
  ($rec | ConvertTo-Json -Compress -Depth 5) | Add-Content -LiteralPath $logPath -Encoding utf8
}

$procs = @(Get-Process -Name "livekit-server" -ErrorAction SilentlyContinue)
if ($procs.Count -eq 0) {
  Write-Log "INFO" @{ event = "livekit_not_running" }
  return
}
foreach ($p in $procs) {
  Stop-Process -Id $p.Id -Force
  Write-Log "WARN" @{ event = "livekit_stopped_for_ip_change"; pid = $p.Id }
}
