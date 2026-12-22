# One-step PC setup for Daily Rep: installs, repairs and updates. Safe to run again: every step checks first
# and skips what is already done. Start it with setup.cmd in the project folder (double-click), or:
#   powershell -ExecutionPolicy Bypass -File backend\scripts\setup.ps1
#   -AddAndroidIp  adds this PC's IP to an existing install, for Android phones that can't find '.local' names.
#   -NoAutoUpdate  turns off the daily self-update (it stays off on later runs); -AutoUpdate turns it back on.
param([switch]$AddAndroidIp, [switch]$NoAutoUpdate, [switch]$AutoUpdate)
$ErrorActionPreference = 'Stop'
$repo = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$frontend = Join-Path $repo 'frontend'
$backend = Join-Path $repo 'backend'

function Write-Step([string]$msg) { Write-Host "`n== $msg" -ForegroundColor Cyan }
function Write-Ok([string]$msg) { Write-Host "   OK  $msg" -ForegroundColor Green }
function Write-Note([string]$msg) { Write-Host "   $msg" }
function Write-Warn([string]$msg) { Write-Host "   !   $msg" -ForegroundColor Yellow }

function Read-Default([string]$question, [string]$default) {
    $answer = Read-Host "   $question [$default]"
    if ([string]::IsNullOrWhiteSpace($answer)) { return $default }
    return $answer.Trim()
}

function Update-SessionPath {
    # winget adds tools to PATH in the registry only; reload it so this same window can use them.
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}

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

function Install-Tool([string]$command, [string]$wingetId, [string]$label) {
    if (Get-Command $command -ErrorAction SilentlyContinue) { Write-Ok "$label is installed"; return }
    Write-Note "Installing $label..."
    Invoke-Checked "Installing $label" { winget install --id $wingetId --exact --silent --accept-package-agreements --accept-source-agreements }
    Update-SessionPath
    if (-not (Get-Command $command -ErrorAction SilentlyContinue)) {
        throw "$label was installed but '$command' is still not found. Close this window and run setup again."
    }
    Write-Ok "$label installed"
}

# WHY: install-once left Caddy (the only part the Wi-Fi talks to) and the other tools on whatever version
# they first got. Re-running setup now also brings them up to date, so security fixes reach every PC.
function Get-WingetState([string]$wingetId) {
    # 'missing' = winget doesn't manage it (installed another way); 'update' = newer version available; else 'current'.
    $ErrorActionPreference = 'Continue'
    $listing = winget list --id $wingetId --exact --accept-source-agreements 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0) { return 'missing' }
    # winget adds an "Available" column only when a newer version exists.
    if ($listing -match '\bAvailable\b') { return 'update' }
    return 'current'
}

function Update-Tool($tool) {
    try {
        $ErrorActionPreference = 'Continue'
        if ($tool.State -eq 'update') {
            $out = winget upgrade --id $tool.Id --exact --silent --accept-package-agreements --accept-source-agreements 2>&1 | Out-String
        }
        else {
            # uv's own installer (not winget) keeps itself up to date with this command.
            $out = uv self update 2>&1 | Out-String
        }
        if ($LASTEXITCODE -ne 0) { throw "exit code $LASTEXITCODE`n$($out.Trim())" }
        Update-SessionPath
        if ($tool.State -eq 'self' -and $out -match 'latest version') { Write-Ok "$($tool.Label) is up to date" }
        else { Write-Ok "$($tool.Label) updated" }
    }
    catch {
        # An update that fails must not block setup: the installed version still works.
        Write-Warn "Couldn't update $($tool.Label), carrying on with the installed version. ($($_.Exception.Message))"
    }
}

function Get-HomeIPv4 {
    # The adapter with a default gateway is the one on the home network (not VPN or virtual switches).
    $cfg = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } | Select-Object -First 1
    if ($cfg) { return @($cfg.IPv4Address)[0].IPAddress }
    return $null
}

function Test-CertCovers([string]$certPath, [string[]]$names) {
    if (-not (Test-Path $certPath)) { return $false }
    try {
        $cert = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2 -ArgumentList $certPath
        if ($cert.NotAfter -lt (Get-Date).AddDays(30)) { return $false }
        $san = ($cert.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.17' } | ForEach-Object { $_.Format($false) }) -join ' '
        foreach ($n in $names) { if ($san -notmatch [regex]::Escape($n)) { return $false } }
        return $true
    }
    catch {
        Write-Warn "Could not read the existing certificate ($($_.Exception.Message)); making a new one."
        return $false
    }
}

try {
    $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    if ($isAdmin) {
        # WHY: the certificate authority, the tasks and the address variable must belong to your normal account.
        throw 'Run setup in a normal window, not as Administrator. It asks for admin rights itself when it needs them.'
    }

    Write-Host 'Daily Rep setup' -ForegroundColor Cyan
    Write-Host 'Every step checks first, so running this again is safe.'

    # 0 -------------------------------------------------------------------------------------------
    # WHY: one button for install, repair and update; updating is just "newest code, then the usual steps".
    Write-Step 'Newest version'
    if ((Test-Path (Join-Path $repo '.git')) -and (Get-Command git -ErrorAction SilentlyContinue)) {
        Push-Location $repo
        try {
            $before = git rev-parse HEAD
            $ErrorActionPreference = 'Continue'
            # --ff-only: never merge or overwrite files you changed yourself.
            # Git's stderr arrives as PowerShell error records; keep their plain text and drop blank lines
            # (which PowerShell 5.1 renders as "System.Management.Automation.RemoteException").
            $pullOutput = (git pull --ff-only 2>&1 | ForEach-Object { "$_".Trim() } |
                Where-Object { $_ -and $_ -notmatch '^System\.Management\.Automation' } | Select-Object -First 2) -join "`n   "
            $pullCode = $LASTEXITCODE
            $ErrorActionPreference = 'Stop'
            if ($pullCode -ne 0) {
                Write-Warn "Couldn't download the newest version, so carrying on with this one. Git said:"
                Write-Note $pullOutput.Trim()
            }
            elseif ((git rev-parse HEAD) -ne $before) { Write-Ok 'Updated to the newest version' }
            else { Write-Ok 'Already the newest version' }
        }
        finally { Pop-Location }
    }
    else {
        Write-Note 'Not a git download (ZIP): to update, download the new ZIP and run setup.cmd in it.'
    }

    # 1 -------------------------------------------------------------------------------------------
    Write-Step '1/7  Tools'
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
        throw 'winget is missing. Install "App Installer" from the Microsoft Store, then run setup again.'
    }
    $tools = @(
        @{ Command = 'node'; Id = 'OpenJS.NodeJS.LTS'; Label = 'Node.js'; Running = $false },
        @{ Command = 'caddy'; Id = 'CaddyServer.Caddy'; Label = 'Caddy'; Running = $true },
        @{ Command = 'mkcert'; Id = 'FiloSottile.mkcert'; Label = 'mkcert'; Running = $false },
        @{ Command = 'uv'; Id = 'astral-sh.uv'; Label = 'uv'; Running = $true }
    )
    foreach ($t in $tools) { Install-Tool $t.Command $t.Id $t.Label }

    Write-Note 'Checking for updates...'
    $pending = @()
    foreach ($t in $tools) {
        $t.State = Get-WingetState $t.Id
        if ($t.State -eq 'update') { $pending += $t }
        elseif ($t.State -eq 'missing') {
            if ($t.Command -eq 'uv') { $t.State = 'self'; $pending += $t }
            else { Write-Warn "$($t.Label) wasn't installed through winget ($($t.Id)), so setup can't update it. Update it yourself, or uninstall it and run setup again." }
        }
        else { Write-Ok "$($t.Label) is up to date" }
    }
    if ($pending.Count -gt 0) {
        # Caddy and uv are in use while the app runs, and Windows won't replace a running program.
        # Step 6 restarts both anyway.
        if (@($pending | Where-Object { $_.Running }).Count -gt 0) {
            powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $backend 'scripts\stop.ps1') | Out-Null
        }
        foreach ($t in $pending) { Update-Tool $t }
    }

    # 2 -------------------------------------------------------------------------------------------
    Write-Step '2/7  Address the phones will use'
    $hostValue = [Environment]::GetEnvironmentVariable('DAILYREP_HOST', 'User')
    if ($hostValue) {
        # WHY: phones store their data under this exact address; changing it would make the app open empty.
        Write-Ok "Keeping the existing address: $hostValue"
        if ($AddAndroidIp) {
            # Adding an address is safe: phones already installed keep using theirs. Only changing one loses data.
            $ip = Get-HomeIPv4
            if (-not $ip) { throw "Couldn't find this PC's IP on the home network. Is it connected?" }
            if ($hostValue -match [regex]::Escape($ip)) { Write-Ok "$ip is already included" }
            else {
                Write-Note "Reserve $ip for this PC in your router (DHCP reservation), or it may change."
                $hostValue = "$hostValue, $ip"
                [Environment]::SetEnvironmentVariable('DAILYREP_HOST', $hostValue, 'User')
                Write-Ok "Address is now: $hostValue"
            }
        }
    }
    else {
        Write-Warn 'Choose once and never change it: phones keep their data under this exact address.'
        $name = Read-Default 'PC name for iPhones' "$($env:COMPUTERNAME.ToLower()).local"
        $names = @($name)
        $ip = Get-HomeIPv4
        if ($ip) {
            Write-Note "Many Android phones can't find '.local' names, so they use the PC's IP: $ip"
            Write-Note 'Only say yes if you have reserved this IP for the PC in your router (DHCP reservation), or it may change.'
            if ((Read-Default 'Add this IP for Android phones? (y/n)' 'y') -match '^[yY]') { $names += $ip }
        }
        $hostValue = $names -join ', '
        [Environment]::SetEnvironmentVariable('DAILYREP_HOST', $hostValue, 'User')
        Write-Ok "Saved address: $hostValue"
    }
    $env:DAILYREP_HOST = $hostValue
    $names = @($hostValue -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ })

    # 3 -------------------------------------------------------------------------------------------
    Write-Step '3/7  HTTPS certificate'
    $certPath = Join-Path $frontend 'cert.pem'
    Push-Location $frontend
    try {
        Invoke-Checked 'mkcert -install' { mkcert -install }
        if (Test-CertCovers $certPath $names) {
            Write-Ok "Certificate already covers $($names -join ', ')"
        }
        else {
            Invoke-Checked 'Creating the certificate' { mkcert -cert-file cert.pem -key-file key.pem @names }
            Write-Ok "Certificate made for $($names -join ', ')"
        }
        Copy-Item (Join-Path (mkcert -CAROOT) 'rootCA.pem') (Join-Path $frontend 'rootCA.crt') -Force
        Write-Ok 'rootCA.crt ready for the phones'
    }
    finally { Pop-Location }

    # 4 -------------------------------------------------------------------------------------------
    Write-Step '4/7  Firewall and network'
    $adminCmds = @()
    if (-not (Get-NetFirewallRule -DisplayName 'Caddy HTTPS 443' -ErrorAction SilentlyContinue)) {
        $adminCmds += "New-NetFirewallRule -DisplayName 'Caddy HTTPS 443' -Direction Inbound -Protocol TCP -LocalPort 443 -Action Allow -Profile Private | Out-Null"
    }
    else { Write-Ok 'Firewall rule for port 443 (Private networks only) exists' }

    $publicNets = @(Get-NetConnectionProfile | Where-Object { $_.NetworkCategory -eq 'Public' })
    foreach ($net in $publicNets) {
        Write-Warn "Network '$($net.Name)' is Public, so phones can't connect on it."
        if ((Read-Default "Is '$($net.Name)' your home network? Set it to Private? (y/n)" 'y') -match '^[yY]') {
            $adminCmds += "Set-NetConnectionProfile -InterfaceIndex $($net.InterfaceIndex) -NetworkCategory Private"
        }
    }

    # WHY: Windows' "Allow access?" popup can add allow-all rules for caddy.exe on Public networks,
    # which would open the PC on café Wi-Fi. Our own rule (port 443, Private only) is all that's needed.
    $looseRules = @(Get-NetFirewallRule -Direction Inbound -Action Allow -Enabled True -ErrorAction SilentlyContinue |
        Where-Object { $_.DisplayName -like 'caddy*' -and $_.DisplayName -ne 'Caddy HTTPS 443' -and $_.Profile -match 'Public|Any' })
    if ($looseRules.Count -gt 0) {
        Write-Warn "$($looseRules.Count) firewall rule(s) let Caddy through on Public networks; removing them."
        foreach ($r in $looseRules) { $adminCmds += "Remove-NetFirewallRule -Name '$($r.Name)'" }
    }

    if ($adminCmds.Count -gt 0) {
        Write-Note 'Windows will ask for admin rights (only for the firewall and network changes above)...'
        $script = ($adminCmds -join '; ')
        Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', $script
        if (-not (Get-NetFirewallRule -DisplayName 'Caddy HTTPS 443' -ErrorAction SilentlyContinue)) {
            throw 'The firewall rule was not created (was the admin prompt declined?). Run setup again and choose Yes.'
        }
        Write-Ok 'Firewall and network updated'
    }

    # 5 -------------------------------------------------------------------------------------------
    Write-Step '5/7  Building the app (takes a minute)'
    Push-Location $frontend
    try {
        Invoke-Checked 'npm install' { npm install --no-audit --no-fund --loglevel=error }
        Invoke-Checked 'npm run build' { npm run build --silent }
        Invoke-Checked 'caddy validate' { caddy validate --config Caddyfile }
    }
    finally { Pop-Location }
    Push-Location $backend
    try { Invoke-Checked 'uv sync' { uv sync --quiet } }
    finally { Pop-Location }
    Write-Ok 'App built'

    # 6 -------------------------------------------------------------------------------------------
    Write-Step '6/7  Starting it (and at every sign-in from now on)'
    $scripts = Join-Path $backend 'scripts'
    # WHY a file, not just the switch: a plain re-run of setup must not quietly turn auto-update back on.
    $dataHome = if ($env:DAILYREP_HOME) { $env:DAILYREP_HOME } else { Join-Path $env:LOCALAPPDATA 'daily-rep' }
    $autoOff = Join-Path $dataHome 'auto-update-off'
    if ($NoAutoUpdate) { New-Item -ItemType Directory -Force $dataHome | Out-Null; Set-Content -Path $autoOff -Value 'off' -Encoding utf8 }
    if ($AutoUpdate) { Remove-Item $autoOff -ErrorAction SilentlyContinue }
    Invoke-Checked 'install-autostart' { powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $scripts 'install-autostart.ps1') }
    powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $scripts 'stop.ps1') | Out-Null
    Invoke-Checked 'start' { powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $scripts 'start.ps1') }
    $healthy = $false
    for ($i = 0; $i -lt 20 -and -not $healthy; $i++) {
        Start-Sleep -Seconds 1
        try { $healthy = (Invoke-RestMethod -Uri 'http://127.0.0.1:8000/api/health' -TimeoutSec 2).status -eq 'ok' } catch { $healthy = $false }
    }
    if (-not $healthy) { throw "The backend didn't start. See %LOCALAPPDATA%\daily-rep\logs\backend.log, or run backend\scripts\status.ps1." }
    Write-Ok 'Running'
    if (Test-Path $autoOff) { Write-Note 'Auto-update: off (setup.cmd -AutoUpdate turns it on)' }
    else { Write-Ok 'Auto-update: on (daily at 04:00)' }

    # 7 -------------------------------------------------------------------------------------------
    Write-Step '7/7  Pairing code'
    Push-Location $backend
    try { $code = uv run --quiet python -m app.pairing; if ($LASTEXITCODE -ne 0) { throw 'Could not read the pairing code.' } }
    finally { Pop-Location }

    $iphone = $names | Where-Object { $_ -notmatch '^\d+\.\d+\.\d+\.\d+$' } | Select-Object -First 1
    $android = ($names | Where-Object { $_ -match '^\d+\.\d+\.\d+\.\d+$' } | Select-Object -First 1)
    if (-not $android) { $android = $iphone }

    Write-Host ''
    Write-Host '  Setup done. Now each phone (README, "Set up a phone"):' -ForegroundColor Green
    Write-Host ''
    Write-Host "   iPhone:   https://$iphone/rootCA.crt   then   https://$iphone"
    Write-Host "   Android:  https://$android/rootCA.crt   then   https://$android"
    Write-Host ''
    Write-Host "   Pairing code:  $code" -ForegroundColor Green
    Write-Host '   (keep it private; show it again any time with backend\scripts\show-token.ps1)'
    Write-Host ''
}
catch {
    Write-Host ''
    Write-Host "[ERROR] $(Get-Date -Format o) setup: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host 'Fix the problem above and run setup again: finished steps are skipped. Help: docs\troubleshooting.md'
    exit 1
}
