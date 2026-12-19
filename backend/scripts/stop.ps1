$ErrorActionPreference = 'Stop'
function Write-Log([string]$msg) { Write-Host "[DEBUG] $(Get-Date -Format o) stop: $msg" }
try {
    foreach ($n in 'DailyRep Backend', 'DailyRep Caddy') {
        Stop-ScheduledTask -TaskName $n -ErrorAction SilentlyContinue
    }
    # WHY: ending the task kills its conhost wrapper, but uv's python child and caddy can outlive it.
    $owners = Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty OwningProcess -Unique
    foreach ($procId in $owners) { Stop-Process -Id $procId -Force; Write-Log "stopped backend process $procId" }
    Get-Process caddy -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.Id -Force; Write-Log "stopped caddy $($_.Id)" }
    Write-Log 'done'
}
catch {
    Write-Host "[ERROR] $(Get-Date -Format o) stop: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
