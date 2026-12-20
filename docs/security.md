# Security

Daily Rep never leaves your home network. Here's what protects your data, and the few things you need to do.

```
 Internet ──✗── router (no port forwarding) ──── home Wi-Fi
                                                    │
                     phone with pairing code ──✓────┤
                     anyone without the code ──✗────┤  (401 "not paired")
                                                    ▼
                                    PC: Caddy :443 (Private networks only)
                                          └─► backend (only reachable from the PC itself)
```

## What protects you

| Threat | Protection |
|---|---|
| Someone on your Wi-Fi reading or changing your data | Every data request needs the **pairing code**: a random 128-bit secret that can't be guessed. |
| Someone on the internet | The backend only listens on the PC itself, and the firewall opens port 443 on **Private** networks only. |
| Café or other public Wi-Fi | The same firewall rule. Setup also removes any rule that lets Caddy through on Public networks. |
| Eavesdropping on the Wi-Fi | Everything is HTTPS, with a certificate only your own devices trust. |
| Huge requests slowing the PC | Caddy refuses `/api` requests over 20 MB. |
| Another website framing or tricking the app | Caddy sends `X-Frame-Options`, `frame-ancestors 'none'`, `nosniff` and `Referrer-Policy`. |

## What you need to do

1. **Never forward a port to the PC in your router.** The app is designed for your home Wi-Fi only.
2. **Keep the pairing code private.** Treat it like a password.
3. **Keep `rootCA-key.pem` secret.** It's in the folder that `mkcert -CAROOT` prints. With it, someone could fake *any* website on your devices. After setup, you can move it to a USB stick. It's only needed to make a new certificate.
4. **Run `setup.cmd` now and then, say monthly.** It brings in security fixes for the app and for the tools it runs on, including Caddy, the part your Wi-Fi talks to.
5. **Use a lock screen on your phone.** The app's data is on the phone, and the app has no lock of its own.

## Lost a phone, or the code leaked

1. On the PC: `backend\scripts\show-token.ps1 -New`. The old code stops working at once.
2. On each of your other phones: Settings → Sync → **Change code** → enter the new code.

## Good to know

- **`rootCA.crt` is public on purpose.** Phones download it from `https://<pc>/rootCA.crt` during setup. It only lets a device *check* your certificate; it can't make new ones. On that first download the phone shows a warning, because it doesn't trust the PC yet. That's expected on your own home Wi-Fi.
- **Not covered:** someone holding your unlocked phone, or malware on the PC itself.
- **Found a security problem?** Please open an issue without the details first, and ask for a private way to report it.
