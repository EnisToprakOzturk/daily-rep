# Gets the newest version and restarts Daily Rep. Start it with update.cmd (double-click).
# Phones pick up the new version the next time they open the app.
$ErrorActionPreference = 'Stop'
$repo = $PSScriptRoot
$scripts = Join-Path $repo 'backend\scripts'

function Invoke-Checked([string]$what, [scriptblock]$block) {
    # WHY: tools like caddy and mkcert print normal info on stderr, which Windows PowerShell 5.1 turns into
    # errors under 'Stop'. Judge by exit code instead, and show the tool's output only when it failed.
    $ErrorActionPreference = 'Continue'
    $output = & $block 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0) {
        Write-Host $output
        throw "$what failed (exit code $LASTEXITCODE). Its output is above."
    }
}

try {
    Push-Location $repo
    try {
        Write-Host '== Downloading the newest version' -ForegroundColor Cyan
        # --ff-only: never merge or overwrite local changes by surprise.
        Invoke-Checked 'git pull' { git pull --ff-only }
        Write-Host '== Building' -ForegroundColor Cyan
        Push-Location frontend
        try {
            Invoke-Checked 'npm install' { npm install --no-audit --no-fund --loglevel=error }
            Invoke-Checked 'npm run build' { npm run build --silent }
        }
        finally { Pop-Location }
        Push-Location backend
        try { Invoke-Checked 'uv sync' { uv sync --quiet } }
        finally { Pop-Location }
    }
    finally { Pop-Location }

    Write-Host '== Restarting' -ForegroundColor Cyan
    powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $scripts 'stop.ps1') | Out-Null
    # Database upgrades run automatically when the backend starts.
    Invoke-Checked 'start' { powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $scripts 'start.ps1') }
    Start-Sleep -Seconds 5
    powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $scripts 'status.ps1')
    if ($LASTEXITCODE -ne 0) { throw 'Updated, but status shows a problem (see above).' }
    Write-Host "`nUpdated." -ForegroundColor Green
}
catch {
    Write-Host "[ERROR] $(Get-Date -Format o) update: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
