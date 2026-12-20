# Prints the pairing code a phone needs (Settings -> Sync -> Pair with PC).
#   -New  makes a new code; every phone must then be paired again. Use it if a phone is lost or the code leaked.
param([switch]$New)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'pause-if-explorer.ps1')
$backendDir = Resolve-Path (Join-Path $PSScriptRoot '..')

try {
    Push-Location $backendDir
    $pyArgs = @('run', 'python', '-m', 'app.pairing')
    if ($New) { $pyArgs += '--new' }
    $code = & uv @pyArgs
    if ($LASTEXITCODE -ne 0) { throw "app.pairing exited with code $LASTEXITCODE" }
    Write-Host ''
    Write-Host "  Pairing code: $code" -ForegroundColor Green
    Write-Host ''
    if ($New) { Write-Host 'Old code no longer works. Pair every phone again.' -ForegroundColor Yellow }
    Write-Host 'Keep this code private: anyone on your Wi-Fi who has it can read and change your data.'
}
catch {
    Write-Host "[ERROR] $(Get-Date -Format o) show-token: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
finally {
    Pop-Location
    Wait-IfStartedFromExplorer 'show-token'
}
