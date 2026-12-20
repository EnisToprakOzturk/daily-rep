# Dot-sourced by scripts people double-click. Started from Explorer ("Run with PowerShell" or a double-click),
# the window closes the moment the script ends, before the output can be read. Only pause then;
# from an open terminal (or when scripted) it returns at once.
function Wait-IfStartedFromExplorer([string]$caller) {
    try {
        $parentId = (Get-CimInstance Win32_Process -Filter "ProcessId=$PID").ParentProcessId
        $parent = (Get-Process -Id $parentId -ErrorAction Stop).ProcessName
        if ($parent -eq 'explorer') { Read-Host 'Press Enter to close' | Out-Null }
    }
    catch {
        Write-Host "[DEBUG] $(Get-Date -Format o) ${caller}: pause check skipped ($($_.Exception.Message))"
    }
}
