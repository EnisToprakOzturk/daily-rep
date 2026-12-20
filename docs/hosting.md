# Deploying daily-rep at home (Windows PC + iPhone)

> **Most people don't need this page:** `setup.cmd` (in the project folder) does steps 0–7b for you, and running it again also updates the app (see the [README](../README.md)). Use this page to see what setup does, to do it by hand, or to [restore a backup](#7b-start-automatically-at-sign-in).

This guide puts the app on your own Windows PC and installs it on your iPhone as a home-screen app (PWA). Everything is free and open source. Nothing is hosted on the internet: the phone talks to your PC over your home Wi-Fi.

```
 iPhone (Safari / Home Screen app)
        │  https://<pc-name>.local   (home Wi-Fi only)
        ▼
 ┌──────────── Windows PC ────────────┐
 │ Caddy  :443  (HTTPS, mkcert cert)  │
 │   ├── /       → frontend/dist      │  the built app
 │   └── /api/*  → 127.0.0.1:8000     │  FastAPI backend (sync)
 └────────────────────────────────────┘
```

**The tools:**
- [Caddy](https://caddyserver.com) is the web server. It serves the app and forwards `/api/*` to the backend, all on one HTTPS address.
- [mkcert](https://github.com/FiloSottile/mkcert) makes a private certificate authority (CA) and an HTTPS certificate for your PC's name. iOS only runs a PWA's offline features over HTTPS, and public CAs won't issue certificates for home names like `mypc.local`.

> **WARNING: pick the hostname once and never change it.**
> iOS stores the app's data (IndexedDB, caches, service worker) under the exact address. If you change the hostname or IP after installing, the app starts empty and any data that hasn't synced is lost.

**Prerequisites:** Windows 10/11, [Node.js](https://nodejs.org) LTS, git, an iPhone on the same Wi-Fi.

---

## 0. Find your PC's name

```powershell
hostname
```

Use the result in **lowercase** wherever this guide says `<pc-name>`. For example, `MyPC` becomes `mypc`, and the address is `https://<pc-name>.local`.

## 1. Install the tools

```powershell
winget install CaddyServer.Caddy
winget install FiloSottile.mkcert
```

> **Open a new PowerShell window afterwards.** Windows that were already open don't see the new commands and report `caddy` or `mkcert` as "not recognized".

Check both:

```powershell
caddy version
mkcert -version
```

## 2. Create the certificate

Run these in a **normal** (not admin) PowerShell, **inside the `frontend` folder**:

```powershell
cd <path-to-repo>\frontend
mkcert -install
mkcert -cert-file cert.pem -key-file key.pem <pc-name>.local
```

- `mkcert -install` creates your private CA and trusts it on the PC. You only do this once per PC.
- The `-cert-file` and `-key-file` flags matter. Without them, mkcert writes `<pc-name>.local.pem` and `<pc-name>.local-key.pem` into whatever folder you're in. Caddy looks for exactly `cert.pem` and `key.pem` next to the `Caddyfile`. If that happened, move and rename the two files into `frontend/`.
- The `.pem` files are git-ignored. Never commit them.

Check that the certificate has the right name:

```powershell
openssl x509 -in cert.pem -noout -ext subjectAltName   # should print DNS:<pc-name>.local
```

(`openssl` comes with Git for Windows. If you don't have it, skip this check.)

## 3. Tell Caddy your hostname

The Caddyfile reads its address from the `DAILYREP_HOST` user environment variable, so no PC name is stored in the repo:

```powershell
[Environment]::SetEnvironmentVariable('DAILYREP_HOST', '<pc-name>.local', 'User')
```

Open a new PowerShell window, then check it:

```powershell
caddy validate --config Caddyfile   # should end with "Valid configuration"
```

If the variable is missing, Caddy fails with "unrecognized global option: tls". `start.ps1` and `status.ps1` check for it and say so.

## 4. Export the root CA for the iPhone

Still in a **normal** PowerShell inside `frontend/`:

```powershell
Copy-Item (Join-Path (mkcert -CAROOT) 'rootCA.pem') rootCA.crt
Get-Item rootCA.crt   # confirm it exists
```

> **Don't use an admin PowerShell for this.** Admin windows open in `C:\Windows\System32`, so the relative path `rootCA.crt` points there instead of your project folder, and the file isn't created where you expect.

- iOS only offers to install a certificate when the file ends in `.crt` or `.cer`. A `.pem` opens as plain text, which is why we copy it to `rootCA.crt`.
- `rootCA.crt` is git-ignored.

> **SECURITY:** never share **`rootCA-key.pem`** (in the folder `mkcert -CAROOT` prints). Anyone who has it can create certificates your devices will trust for any website. Only `rootCA.crt` goes to the phone.

## 5. Trust the root CA on the iPhone

**Get `rootCA.crt` onto the phone.** AirDrop needs a Mac, so use one of these:
- email it to yourself as an attachment
- upload it to iCloud Drive (icloud.com works in any browser)
- copy it over USB

**Then on the iPhone:**
1. Tap the file in Mail or Files. You should see **"Profile Downloaded"**. If you only see text, open it from the Files app instead.
2. Settings → General → **VPN & Device Management** → the mkcert profile → **Install**.
3. Settings → General → About → **Certificate Trust Settings** → turn on full trust for the mkcert root.

You can't skip step 3. Without it, Safari still shows a certificate warning.

## 6. Open the firewall (admin)

This is the only step that needs an **Administrator** PowerShell:

```powershell
New-NetFirewallRule -DisplayName "Caddy HTTPS 443" -Direction Inbound -Protocol TCP -LocalPort 443 -Action Allow -Profile Private
```

Then make sure Windows treats your home Wi-Fi as **Private**: Settings → Network & internet → Wi-Fi → your network → Network profile type → **Private**. The rule above doesn't apply on Public networks.

## 7. Build and run

In a **normal** PowerShell inside `frontend/`. Caddy's `root * dist` path is relative to the folder you start it from.

```powershell
npm install        # first time only
npm run build
caddy run
```

This is for a first test. Once it works, stop it with `Ctrl+C` and set up **7b** so Caddy and the backend start on their own. Without the backend, the app still works fully offline, but nothing syncs.

## 7b. Start automatically at sign-in

The backend (FastAPI + SQLite) needs [uv](https://docs.astral.sh/uv/): `winget install astral-sh.uv`, then open a new PowerShell window.

```powershell
cd backend
uv sync                                                   # first time only
powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1
powershell -ExecutionPolicy Bypass -File scripts\start.ps1  # start now instead of at next sign-in
powershell -ExecutionPolicy Bypass -File scripts\status.ps1 # both "Running", "Backend health: ok"
```

This registers two Task Scheduler tasks, **DailyRep Backend** and **DailyRep Caddy**. They start hidden when you sign in to Windows. Re-running the install replaces them; `install-autostart.ps1 -Uninstall` removes them. `stop.ps1` stops both.

**Where your data lives:** `%LOCALAPPDATA%\daily-rep` (e.g. `C:\Users\<you>\AppData\Local\daily-rep`), outside the code folder, so cleaning or deleting the repo can't take it with it. Set the `DAILYREP_HOME` environment variable to use another folder.

| Folder | What |
|---|---|
| `data/daily-rep.sqlite3` | The database: the second copy of everything on the phone. |
| `photos/` | Exercise photos. |
| `backups/` | One copy of the database per day (taken at that day's first sync), newest 14 kept. |
| `logs/backend.log` | Backend log, rotated at 1 MB. |

**Restore a daily backup** (if the database is damaged):
1. Run `stop.ps1`.
2. In `%LOCALAPPDATA%\daily-rep`, copy `backups\daily-rep-YYYY-MM-DD.sqlite3` over `data\daily-rep.sqlite3`, and delete `data\daily-rep.sqlite3-wal` and `-shm` if present.
3. Run `start.ps1`.
4. **On the phone, at home:** Settings → Sync → **Send everything again**. The phone only sends what it hasn't sent before, so without this step anything synced after the backup date would stay missing from the PC.

**New or wiped phone:** install the app (step 8), open it at home, and it pulls everything from the PC on its first sync.

## 8. Install the app on the iPhone

1. Open **Safari** (it has to be Safari) and go to `https://<pc-name>.local`.
2. Tap Share → **Add to Home Screen**.
3. From now on, open it from the Home Screen icon.
4. Pair it: on the PC run `backend\scripts\show-token.ps1`, then in the app go to Settings → Sync, type the code and tap **Pair**. The PC refuses data from any phone that isn't paired.

---

## Day-to-day

| Task | How |
|---|---|
| **Stop the server** | `backend\scripts\stop.ps1`. `start.ps1` starts it again; `status.ps1` shows whether it's up. |
| **Use the app away from home** | Nothing to do. The app runs offline from the phone's storage, and changes sync the next time the phone reaches the PC. |
| **Ship an update** | `npm run build` in `frontend/`. Caddy serves the new files right away; the installed app picks up the new version the next time you launch it. A backend change: `stop.ps1`, then `start.ps1` (database upgrades run automatically at start). |
| **Start again after a reboot** | Nothing to do: both start when you sign in. |

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `caddy` / `mkcert` "not recognized" | The terminal was opened before you installed them. Open a new PowerShell window. |
| `cert.pem` not found when Caddy starts | mkcert saved the files under its default names in another folder. Redo step 2 with `-cert-file` / `-key-file` from inside `frontend/`, or move and rename the files. |
| `rootCA.crt` wasn't created | You ran the copy in an admin window, which works in `System32`. Use a normal window inside `frontend/`. |
| The phone shows the certificate as text | It was sent as `.pem`. Send `rootCA.crt` instead. |
| Safari warns "not private" | Full trust isn't turned on (step 5.3), or the certificate isn't for this exact name (step 2 check). |
| Safari can't find `<pc-name>.local` | `.local` names rely on mDNS. Check that the phone and PC are on the same Wi-Fi, the network is Private, and `caddy run` is running. If it still fails, reserve a fixed IP for the PC on your router (DHCP reservation) and use it everywhere instead of the name: `mkcert -cert-file cert.pem -key-file key.pem 192.168.x.x`, and `192.168.x.x {` in the Caddyfile. **Decide this before step 8.** |
| The page loads on the PC but not on the phone | It's the firewall: redo step 6 and check the network is Private. |

## Device verification checklist

On the iPhone, with the app opened from the Home Screen:

- [ ] (a) The app opens in airplane mode.
- [ ] (b) The screen stays on through a 2-minute rest.
- [ ] (c) Locking the phone for 30s during a rest and coming back shows the correct time.
- [ ] (d) Force-quitting mid-session and reopening offers Resume.
- [ ] (e) After reconnecting to Wi-Fi, Settings → Sync now shows "Pushed …, pulled …".
