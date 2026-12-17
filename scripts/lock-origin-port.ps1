<#
.SYNOPSIS
  Stops other machines from reaching the production origin (port 4652) directly.

.DESCRIPTION
  The public site is reached only through the Cloudflare tunnel, which connects
  to http://localhost:4652 on this machine. Node listens on every interface, so
  anything on the LAN (or anything the router forwards) can skip Cloudflare's
  geo-block, bot rules and rate limits by hitting port 4652 directly.

  This adds a Windows Firewall rule that blocks inbound TCP 4652. Loopback
  traffic (the tunnel, Myra's agent, the deploy checks) is not filtered by
  Windows Firewall, so nothing local is affected. The script proves that: it
  re-checks http://127.0.0.1:4652/api/version after adding the rule and removes
  the rule again if the check fails.

  Run from an ELEVATED PowerShell:
    .\scripts\lock-origin-port.ps1            # apply
    .\scripts\lock-origin-port.ps1 -Remove    # undo
#>
param([switch]$Remove)

$ruleName = "SuwaneeGamers origin 4652 - block non-local"
$ErrorActionPreference = "Stop"

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { throw "Run this from an elevated PowerShell (Run as administrator)." }

if ($Remove) {
  Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  Write-Host "Removed rule '$ruleName'."
  return
}

Write-Host "Existing inbound rules that mention port 4652 (review any 'Allow' ones):"
Get-NetFirewallPortFilter -Protocol TCP | Where-Object { $_.LocalPort -eq "4652" } | ForEach-Object {
  $rule = Get-NetFirewallRule -AssociatedNetFirewallPortFilter $_
  "  {0} | enabled={1} | {2} | {3}" -f $rule.DisplayName, $rule.Enabled, $rule.Direction, $rule.Action
}

function Test-Origin {
  try { (Invoke-WebRequest -Uri "http://127.0.0.1:4652/api/version" -UseBasicParsing -TimeoutSec 10).StatusCode -eq 200 }
  catch { $false }
}

if (-not (Test-Origin)) { throw "The site isn't answering on 127.0.0.1:4652 even before the change; fix that first." }

Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Action Block -Protocol TCP -LocalPort 4652 `
  -Profile Any | Out-Null

if (Test-Origin) {
  Write-Host "OK: rule added and 127.0.0.1:4652 still answers. LAN access to port 4652 is now blocked."
  Write-Host "Confirm the tunnel path too:  curl.exe -s -o NUL -w '%{http_code}' https://www.suwaneegamers.net/platform"
} else {
  Get-NetFirewallRule -DisplayName $ruleName | Remove-NetFirewallRule
  throw "Local access broke after adding the rule, so it was removed again. Nothing changed."
}
