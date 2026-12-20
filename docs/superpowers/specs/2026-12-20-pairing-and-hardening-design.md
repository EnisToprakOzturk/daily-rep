# Pairing code and hardening (2026-12-20)

**Why:** before making the repo public, a review found that anyone on the home Wi-Fi could read or overwrite all data through `/api/sync`, and that the PC name was in the code.

**Decisions (owner, 2026-12-20):**
- **Token, not a login.** One owner per PC, so one shared 128-bit secret blocks other devices on the LAN as well as a login would, with no passwords, sessions or extra screens. A full login is only worth building if one server ever serves several people.
- The backend creates `token.txt` in the data folder on first start. `show-token.ps1` prints it in groups (`abcd-ef01-…`), and `-New` replaces it. The backend reads the file on every request, so a new code works without a restart.
- `/api/health` stays open: `status.ps1` uses it, and it reveals nothing.
- The phone stores the code in meta `sync_token`. Settings → Sync shows "Not paired with the PC" with a code field and **Pair**, which saves the code and syncs at once. Once paired it shows "Paired with the PC" and **Change code**. Unpaired phones work fully offline; only sync waits.
- **Caddy address from the `DAILYREP_HOST` user environment variable**, so no PC name lives in the repo. `start.ps1` and `install-autostart.ps1` refuse to run without it, and `status.ps1` reports it.
- **Hardening in Caddy:** 20 MB cap on `/api/*` bodies, `X-Frame-Options DENY`, `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy no-referrer`, no `Server` header. No full CSP for now: it would need testing against the service worker and the inline styles.
- `status.ps1` warns when a connected network is Public. README gains a Security section: never port-forward, keep `rootCA-key.pem` offline, rotate the code if a phone is lost.

**Not covered:** someone holding the unlocked phone (the phone's lock screen covers that), and a malicious app on the PC itself.
