# Registers Task Scheduler tasks, all hidden:
#   "DailyRep Backend" (FastAPI on 127.0.0.1:8000) and "DailyRep Caddy" (HTTPS front door for the phone), at sign-in;
#   "DailyRep Update" (app.updater: pulls, builds and restarts when there's a new version), daily at 04:00 and
#   10 minutes after sign-in. It is left out, or removed, while the file <data folder>\auto-update-off exists.
# Re-running replaces them. -Uninstall removes all three.
param([switch]$Uninstall)

$ErrorActionPreference = 'Stop'
$repo = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$backendDir = Join-Path $repo 'backend'
$frontendDir = Join-Path $repo 'frontend'
$names = 'DailyRep Backend', 'DailyRep Caddy', 'DailyRep Update'

function Write-Log([string]$msg) { Write-Host "[DEBUG] $(Get-Date -Format o) install-autostart: $msg" }

try {
    if ($Uninstall) {
        foreach ($n in $names) {
            if (Get-ScheduledTask -TaskName $n -ErrorAction SilentlyContinue) {
                Unregister-ScheduledTask -TaskName $n -Confirm:$false
                Write-Log "removed task '$n'"
            }
        }
        exit 0
    }

    # Caddy reads the address from this user variable; unset, it fails with a confusing "unrecognized global option" error.
    $hostName = [Environment]::GetEnvironmentVariable('DAILYREP_HOST', 'User')
    if (-not $hostName) {
        throw "DAILYREP_HOST is not set. Run: [Environment]::SetEnvironmentVariable('DAILYREP_HOST', '<pc-name>.local', 'User')  (README, Step 4)"
    }

    # Full paths: Task Scheduler does not get the PATH additions of an interactive shell.
    $uv = (Get-Command uv -ErrorAction Stop).Source
    $caddy = (Get-Command caddy -ErrorAction Stop).Source
    # conhost --headless runs a console program with no window (built into Windows 11).
    $conhost = Join-Path $env:WINDIR 'System32\conhost.exe'

    $trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
    # No time limit, restart a crashed process, and keep running on battery.
    $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 `
        -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

    $backend = New-ScheduledTaskAction -Execute $conhost -WorkingDirectory $backendDir `
        -Argument "--headless `"$uv`" run uvicorn app.main:app --host 127.0.0.1 --port 8000"
    Register-ScheduledTask -TaskName 'DailyRep Backend' -Action $backend -Trigger $trigger -Settings $settings -Force | Out-Null
    Write-Log "registered 'DailyRep Backend' ($backendDir)"

    $front = New-ScheduledTaskAction -Execute $conhost -WorkingDirectory $frontendDir `
        -Argument "--headless `"$caddy`" run"
    Register-ScheduledTask -TaskName 'DailyRep Caddy' -Action $front -Trigger $trigger -Settings $settings -Force | Out-Null
    Write-Log "registered 'DailyRep Caddy' ($frontendDir)"

    # Same data folder rule as backend/app/config.py.
    $dataHome = if ($env:DAILYREP_HOME) { $env:DAILYREP_HOME } else { Join-Path $env:LOCALAPPDATA 'daily-rep' }
    if (Test-Path (Join-Path $dataHome 'auto-update-off')) {
        if (Get-ScheduledTask -TaskName 'DailyRep Update' -ErrorAction SilentlyContinue) {
            Unregister-ScheduledTask -TaskName 'DailyRep Update' -Confirm:$false
        }
        Write-Log "auto-update is off: 'DailyRep Update' not registered"
    }
    else {
        $daily = New-ScheduledTaskTrigger -Daily -At '04:00'
        $logon = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
        $logon.Delay = 'PT10M'
        # WHY no restart-on-failure: a failed update already rolled back; the next trigger tries again.
        $updSettings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 30) `
            -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
        # WHY the repo root and --no-project: the updater runs 'uv sync', which can't replace backend\.venv while
        # running from it, and started from backend\ uv would pick that venv even with --no-project.
        $update = New-ScheduledTaskAction -Execute $conhost -WorkingDirectory $repo `
            -Argument "--headless `"$uv`" run --no-project python backend\run_updater.py"
        Register-ScheduledTask -TaskName 'DailyRep Update' -Action $update -Trigger $daily, $logon -Settings $updSettings -Force | Out-Null
        Write-Log "registered 'DailyRep Update' (daily 04:00 and 10 min after sign-in)"
    }
    Write-Log "done. They start at next sign-in; run scripts\start.ps1 to start them now."
}
catch {
    Write-Host "[ERROR] $(Get-Date -Format o) install-autostart: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
