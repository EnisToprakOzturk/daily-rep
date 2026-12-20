# Prints the pairing code a phone needs (Settings -> Sync -> Pair with PC).
#   -New  makes a new code; every phone must then be paired again. Use it if a phone is lost or the code leaked.
param([switch]$New)

$ErrorActionPreference = 'Stop'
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
    # WHY: started by double-click or "Run with PowerShell", the window closes the moment the script ends,
    # before the code can be read. Only pause then; from an open terminal (or scripted) it exits normally.
    try {
        $parentId = (Get-CimInstance Win32_Process -Filter "ProcessId=$PID").ParentProcessId
        $parent = (Get-Process -Id $parentId -ErrorAction Stop).ProcessName
        if ($parent -eq 'explorer') { Read-Host 'Press Enter to close' | Out-Null }
    }
    catch {
        Write-Host "[DEBUG] $(Get-Date -Format o) show-token: pause check skipped ($($_.Exception.Message))"
    }
}
