$ErrorActionPreference = 'Stop'
foreach ($n in 'DailyRep Backend', 'DailyRep Caddy') {
    $t = Get-ScheduledTask -TaskName $n -ErrorAction SilentlyContinue
    if ($t) { Write-Host "$n : $($t.State)" } else { Write-Host "$n : not installed (run install-autostart.ps1)" }
}
try {
    $h = Invoke-RestMethod -Uri 'http://127.0.0.1:8000/api/health' -TimeoutSec 3
    Write-Host "Backend health: $($h.status)"
}
catch {
    Write-Host "Backend health: not reachable ($($_.Exception.Message))" -ForegroundColor Yellow
    exit 1
}
