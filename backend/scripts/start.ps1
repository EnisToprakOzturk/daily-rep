$ErrorActionPreference = 'Stop'
try {
    # Caddy reads the address from this user variable; unset, it fails with a confusing "unrecognized global option" error.
    $hostName = [Environment]::GetEnvironmentVariable('DAILYREP_HOST', 'User')
    if (-not $hostName) {
        throw "DAILYREP_HOST is not set. Run: [Environment]::SetEnvironmentVariable('DAILYREP_HOST', '<pc-name>.local', 'User')  (README, Step 4)"
    }
    foreach ($n in 'DailyRep Backend', 'DailyRep Caddy') {
        Start-ScheduledTask -TaskName $n
        Write-Host "[DEBUG] $(Get-Date -Format o) start: started '$n'"
    }
}
catch {
    Write-Host "[ERROR] $(Get-Date -Format o) start: $($_.Exception.Message). Did you run install-autostart.ps1?" -ForegroundColor Red
    exit 1
}
