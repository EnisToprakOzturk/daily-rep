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
    $caddies = @(Get-Process caddy -ErrorAction SilentlyContinue)
    $caddies | ForEach-Object { Stop-Process -Id $_.Id -Force; Write-Log "stopped caddy $($_.Id)" }
    # WHY wait: Stop-Process returns before the process is gone; the updater renames files these still hold open.
    $ids = @($owners) + @($caddies | ForEach-Object { $_.Id }) | Where-Object { $_ }
    if ($ids) { Wait-Process -Id $ids -Timeout 15 -ErrorAction SilentlyContinue }
    if ($ids | Where-Object { Get-Process -Id $_ -ErrorAction SilentlyContinue }) { throw 'a process did not exit within 15 s' }
    Write-Log 'done'
}
catch {
    Write-Host "[ERROR] $(Get-Date -Format o) stop: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
