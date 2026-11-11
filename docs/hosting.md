# Home hosting with Caddy and mkcert

Caddy serves the built PWA at `/` and proxies `/api/*` to FastAPI on `127.0.0.1:8000`, all on one HTTPS origin. mkcert provides a locally trusted certificate (iOS requires HTTPS for service workers). Everything is free and open source.

> **WARNING: never change the hostname after installing the app.**
> iOS ties the PWA's stored data (IndexedDB, caches, service worker) to the exact origin. A new hostname or IP means an empty app and lost unsynced data. Pick the name once.

Replace `<pc-name>` everywhere below (including in `frontend/Caddyfile`) with your PC's hostname (`hostname` in PowerShell, lowercase).

## 1. Install tools (PowerShell)

```powershell
winget install CaddyServer.Caddy
winget install FiloSottile.mkcert
```

Open a new terminal afterwards so `caddy` and `mkcert` are on PATH.

## 2. Create the certificate

```powershell
mkcert -install
cd frontend
mkcert -cert-file cert.pem -key-file key.pem <pc-name>.local
```

The file names must match the `tls` line in the Caddyfile. Do not commit the `.pem` files.

`.local` names need mDNS. Windows 10/11 answers for its own hostname, so this normally works on the same Wi-Fi. If it does not resolve on the iPhone, fall back to a DHCP-reserved IP on your router and issue the cert for that IP (`mkcert -cert-file cert.pem -key-file key.pem 192.168.x.x`), then use the IP as the Caddyfile site address.

## 3. Trust the root CA on the iPhone

The root CA is in the folder printed by:

```powershell
mkcert -CAROOT
```

Copy the root CA to a `.crt` file. iOS Mail and Files usually only offer to install a profile for `.crt`/`.cer` files; a `.pem` attachment typically opens as a text preview.

```powershell
Copy-Item (Join-Path (mkcert -CAROOT) 'rootCA.pem') rootCA.crt
```

Send `rootCA.crt` (never `rootCA-key.pem`) to the iPhone. AirDrop needs a Mac, so instead email it to yourself, put it in iCloud Drive, or copy it over USB.

On the iPhone:
1. Open the file. The "Allow profile download" prompt only appears when the file is opened in Safari or as a profile; if you only see a text preview, the file was not treated as a certificate.
2. Install the downloaded profile: on iOS 18 it is under Settings -> General -> VPN & Device Management -> Downloaded Profile -> Install.
3. Settings -> General -> About -> Certificate Trust Settings -> enable full trust for the mkcert root.

## 4. Open the firewall

Run in an elevated PowerShell:

```powershell
New-NetFirewallRule -DisplayName "Caddy HTTPS 443" -Direction Inbound -Protocol TCP -LocalPort 443 -Action Allow -Profile Private
```

Make sure your home Wi-Fi network is set to the Private profile on the PC.

## 5. Build and run

Run both from `frontend/`; the Caddyfile's `root * dist` is relative to where `caddy run` starts.

```powershell
cd frontend
npm run build
caddy run
```

Start the FastAPI backend on `127.0.0.1:8000` as well. After each new `npm run build`, the installed app picks up the update on its next launch (the entry files are served with `no-cache`).

## Device verification checklist

To be done by the owner on the physical iPhone. Open `https://<pc-name>.local` in Safari, Add to Home Screen, then confirm:

- [ ] (a) The app opens in airplane mode.
- [ ] (b) The screen stays on through a 2-minute rest.
- [ ] (c) Locking the phone for 30s during rest and returning shows the correct time.
- [ ] (d) Force-quitting mid-session and reopening offers Resume.
- [ ] (e) After reconnecting to Wi-Fi, the rows appear in Postgres.
