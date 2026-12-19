$ErrorActionPreference = 'Stop'
try {
    foreach ($n in 'DailyRep Backend', 'DailyRep Caddy') {
        Start-ScheduledTask -TaskName $n
        Write-Host "[DEBUG] $(Get-Date -Format o) start: started '$n'"
    }
}
catch {
    Write-Host "[ERROR] $(Get-Date -Format o) start: $($_.Exception.Message). Did you run install-autostart.ps1?" -ForegroundColor Red
    exit 1
}
