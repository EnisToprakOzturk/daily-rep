# Registers two Task Scheduler tasks that start at sign-in, hidden:
#   "DailyRep Backend" (FastAPI on 127.0.0.1:8000) and "DailyRep Caddy" (HTTPS front door for the phone).
# Re-running replaces them. -Uninstall removes both.
param([switch]$Uninstall)

$ErrorActionPreference = 'Stop'
$repo = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$backendDir = Join-Path $repo 'backend'
$frontendDir = Join-Path $repo 'frontend'
$names = 'DailyRep Backend', 'DailyRep Caddy'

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
    Write-Log "done. They start at next sign-in; run scripts\start.ps1 to start them now."
}
catch {
    Write-Host "[ERROR] $(Get-Date -Format o) install-autostart: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
