$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'pause-if-explorer.ps1')
$problems = 0

foreach ($n in 'DailyRep Backend', 'DailyRep Caddy', 'DailyRep Update') {
    $t = Get-ScheduledTask -TaskName $n -ErrorAction SilentlyContinue
    if ($t) { Write-Host "$n : $($t.State)" } else { Write-Host "$n : not installed (run setup.cmd)" }
}

$dataHome = if ($env:DAILYREP_HOME) { $env:DAILYREP_HOME } else { Join-Path $env:LOCALAPPDATA 'daily-rep' }
$statePath = Join-Path $dataHome 'update-state.json'
if (Test-Path $statePath) {
    try {
        $u = Get-Content $statePath -Raw -Encoding utf8 | ConvertFrom-Json
        $line = "Last update check: $($u.last_check) - $($u.result): $($u.message)"
        if ($u.result -in 'failed', 'needs_setup', 'dirty') {
            Write-Host "$line (details: $(Join-Path $dataHome 'logs\update.log'))" -ForegroundColor Yellow
            $problems++
        }
        else { Write-Host $line }
    }
    catch { Write-Host "Last update check: unreadable ($($_.Exception.Message))" -ForegroundColor Yellow }
}

$hostName = [Environment]::GetEnvironmentVariable('DAILYREP_HOST', 'User')
if ($hostName) { Write-Host "Address (DAILYREP_HOST): $hostName" }
else { Write-Host 'Address: DAILYREP_HOST is not set, Caddy cannot start (README, Step 4)' -ForegroundColor Yellow; $problems++ }

# WHY: on a Public network profile the firewall rule (Private only) does not apply, and Public usually
# means a network you don't control; either way, phones there must not reach the backend.
try {
    $public = @(Get-NetConnectionProfile | Where-Object { $_.NetworkCategory -eq 'Public' })
    foreach ($p in $public) {
        Write-Host "Network '$($p.Name)' is Public: phones can't connect on it. If it's your home Wi-Fi, set it to Private (README, Step 5)." -ForegroundColor Yellow
        $problems++
    }
}
catch {
    Write-Host "Network check skipped: $($_.Exception.Message)" -ForegroundColor Yellow
}

try {
    $h = Invoke-RestMethod -Uri 'http://127.0.0.1:8000/api/health' -TimeoutSec 3
    Write-Host "Backend health: $($h.status)"
}
catch {
    Write-Host "Backend health: not reachable ($($_.Exception.Message))" -ForegroundColor Yellow
    $problems++
}
Wait-IfStartedFromExplorer 'status'
if ($problems -gt 0) { exit 1 }
