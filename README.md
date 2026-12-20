# Daily Rep

Daily Rep is a workout and habit tracker for your phone. It runs from a Windows PC on your own Wi-Fi. It has no accounts, no cloud and no subscriptions. Everything in it is free and open source.

```
 Phone (iPhone or Android)                Windows PC (at home)
 ┌──────────────────────────┐  home Wi-Fi  ┌─────────────────────────────────┐
 │ Daily Rep (Home Screen)  │ ───────────► │ Caddy :443  HTTPS front door    │
 │  • works fully offline   │   https://   │   ├── /      → frontend/dist    │
 │  • data kept on phone    │  <pc>.local  │   └── /api/* → FastAPI :8000    │
 │  • syncs when it can     │ ◄─────────── │        └── SQLite + daily backups│
 └──────────────────────────┘              └─────────────────────────────────┘
```

- **The phone is the main copy.** The app runs from the phone's storage, so it also works at the gym, outdoors and in airplane mode.
- **The PC is the second copy.** When the phone is back on your home Wi-Fi, it syncs. The PC keeps the database and 14 days of daily backups. It is also where Excel and JSON exports come from.

---

## Part 1: What the app does

The app has four tabs, plus Settings (the cog icon).

| Tab | What you do there |
|---|---|
| **Today** | Tick off habits and the Workout habit. Log an activity (name, duration, distance in km or m). Log slips of bad habits (shown in red, with "last: N days ago"). Enter sleep hours and a note. Habit streaks are shown, and so is a This-week grid. The workout goal is 4 per week, Monday to Sunday. Swipe left or right to change the day. You can edit the last 7 days. |
| **History** | Week, month and year views of habits and workouts. Tap a workout to see every set. |
| **Progress** | A trophy page for each exercise. It shows best sets, reps, hold times and weight over time. |
| **Routines** | Build routines and start a workout. The **Exercises** button here opens your exercise library. |

**During a workout:**
- **Rep sets:** tap when a set is done. **Holds:** a 3-2-1 countdown, then the hold ends by itself when it reaches the target.
- **Per-side exercises:** Left, then tap, then Right.
- **Rest timer:** beeps at the end of a rest, shows what comes next, and moves on by itself.
- **Weights:** one weight per exercise. Change it with −/+ 2.5 kg during the workout and it becomes the new default, which is how you do progressive overload.
- **Other controls:** Pause, Skip set, Undo set (tap twice), Swap exercise, supersets. There is also a **quick workout**: pick exercises as you go, with no routine.
- **Screen and crashes:** the screen stays on during a workout. If the app is closed mid-workout, it offers **Resume** when you open it again.

**Settings:** add habits (normal or bad), **Sync now**, **Send everything again** (use this after restoring a PC backup), **Export** (Excel, Share JSON, Copy for Claude), and **Import routines**.

---

## Part 2: Who can use one PC

One PC is **one person's** data. There are no logins. Every phone that opens the PC's address sees and syncs the **same** habits, routines and workouts.

- ✅ Your iPhone and your Android tablet on one PC: fine, they share your data.
- ❌ You and a friend on one PC: your data would mix. Each person should run their own copy on their own PC (Part 3).

---

## Part 3: Set up the PC (once)

**You need:** Windows 10 or 11, [Node.js](https://nodejs.org) LTS, [git](https://git-scm.com), and a phone on the same Wi-Fi as the PC.

### Step 1: Install the tools

```powershell
winget install CaddyServer.Caddy
winget install FiloSottile.mkcert
winget install astral-sh.uv
git clone https://github.com/EnisToprakOzturk/daily-rep.git
```

**Close PowerShell and open a new window** after this. A window that was already open won't find `caddy`, `mkcert` or `uv`.

### Step 2: Choose the address the phones will use

> ⚠️ **Choose it once and never change it.** The phone stores all its data under this exact address. If you change it later, the app opens empty, and anything that hadn't synced yet is lost.

1. Find your PC's name with `hostname`, and write it in **lowercase**. For example, `Toprak` becomes `toprak.local`.
2. In your router, give the PC a **fixed IP** (this is called a DHCP reservation), for example `192.168.1.50`. To see the PC's current IP, run `ipconfig` and look at the IPv4 Address line.

You will use the **name** on iPhones and the **IP** on Android. iPhones always find `.local` names, but many Android phones can't. The certificate covers both.

### Step 3: Create the HTTPS certificate

Use a **normal** PowerShell window, not an admin one, inside the `frontend` folder:

```powershell
cd daily-rep\frontend
mkcert -install
mkcert -cert-file cert.pem -key-file key.pem toprak.local 192.168.1.50
Copy-Item (Join-Path (mkcert -CAROOT) 'rootCA.pem') rootCA.crt
```

Replace `toprak.local` and `192.168.1.50` with your own name and IP.

- Phones only allow offline apps over HTTPS. `mkcert` creates a private certificate authority that only your own devices will trust.
- `rootCA.crt` is the file you'll install on each phone.
- > 🔒 **Never share `rootCA-key.pem`.** It is in the folder that `mkcert -CAROOT` prints. Anyone who has it can make certificates your phone will trust for any website.

### Step 4: Put your address in the Caddyfile

Edit line 3 of `frontend/Caddyfile` so it lists your name and your IP:

```diff
- toprak.local {
+ toprak.local, 192.168.1.50 {
```

Then check it:

```powershell
caddy validate --config Caddyfile   # should end with "Valid configuration"
```

### Step 5: Open the firewall

This is the only step that needs an **Administrator** PowerShell:

```powershell
New-NetFirewallRule -DisplayName "Caddy HTTPS 443" -Direction Inbound -Protocol TCP -LocalPort 443 -Action Allow -Profile Private
```

Then go to Windows Settings → Network & internet → Wi-Fi → your network, and set **Network profile type** to **Private**.

### Step 6: Build the app and start it automatically

Use a normal PowerShell window, starting in the `daily-rep` folder:

```powershell
cd frontend
npm install
npm run build
cd ..\backend
uv sync
powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1
powershell -ExecutionPolicy Bypass -File scripts\start.ps1
powershell -ExecutionPolicy Bypass -File scripts\status.ps1
```

`status.ps1` should print **Running** for both tasks, and **Backend health: ok**. From now on, both start hidden every time you sign in to Windows.

**Check it on the PC:** open `https://toprak.local` in a browser. You should see the app with no certificate warning.

---

## Part 4: Set up a phone

Each phone needs the certificate once. Then you install the app.

### 📱 iPhone / iPad

**A. Trust the certificate**
1. Send `frontend\rootCA.crt` to the phone. You can email it to yourself or put it in iCloud Drive. AirDrop needs a Mac.
2. Tap the file. You should see **"Profile Downloaded"**. If it opens as text, open it from the **Files** app instead.
3. Go to Settings → General → **VPN & Device Management**, tap the mkcert profile, then tap **Install**.
4. Go to Settings → General → About → **Certificate Trust Settings** and turn on the mkcert root. *Don't skip this step.*

**B. Install the app**
1. Open **Safari** (it has to be Safari) and go to `https://toprak.local`.
2. Tap Share → **Add to Home Screen**.
3. From now on, always open the app from the Home Screen icon.

### 🤖 Android

**A. Trust the certificate**
1. Copy `frontend\rootCA.crt` to the phone, for example by email, Google Drive or USB, and save it to Downloads.
2. Go to Settings → Security (or Security & privacy) → More security settings → **Encryption & credentials** → **Install a certificate** → **CA certificate**. Tap "Install anyway", then pick `rootCA.crt`.
   *Menu names differ between brands. If you can't find it, search Settings for **"CA certificate"**.*
3. If Android asks you to set a screen lock, do it. Android won't install certificates without one.

**B. Install the app**
1. Open **Chrome** and go to `https://192.168.1.50`, your PC's IP. *(If `https://toprak.local` works on your phone, you can use that instead. Either way, keep using the same address forever.)*
2. Tap the ⋮ menu → **Install app** (or **Add to Home screen**).
3. From now on, always open the app from the Home Screen icon.

### ✅ Check that it works
- [ ] Open the app → Settings → **Sync now**. It shows "Synced ✓".
- [ ] Turn on airplane mode and open the app again. It still loads.
- [ ] Start a short workout, lock the phone during a rest, and come back. The timer is still correct.

---

## Part 5: Day to day

| What | How |
|---|---|
| Use it away from home | Nothing to do. It works offline and syncs when you're home again. |
| After the PC restarts | Nothing to do. It starts when you sign in. |
| Stop or start the server | `backend\scripts\stop.ps1` / `start.ps1` / `status.ps1` |
| Update the app | `git pull`, then run `npm run build` in `frontend/`. Phones pick up the new version the next time they open the app. If the backend changed too: `stop.ps1`, then `start.ps1`. |
| Where the PC keeps the data | `%LOCALAPPDATA%\daily-rep`: `data\` (database), `backups\` (one per day, 14 kept), `photos\`, `logs\` |
| New or wiped phone | Do Part 4 again at home. The app pulls everything from the PC. |
| Restore a backup | See [docs/hosting.md](docs/hosting.md), section 7b. Afterwards, on the phone: Settings → **Send everything again**. |

## Troubleshooting

| Problem | Fix |
|---|---|
| `caddy` / `mkcert` / `uv` "not recognized" | Open a new PowerShell window. |
| "Not private" / certificate warning | The certificate isn't fully trusted on the phone (iPhone: step A4). Or you're using an address that wasn't in the `mkcert` command in Step 3. |
| The phone can't find `toprak.local` | Use the IP instead. Android often can't resolve `.local` names. |
| It loads on the PC but not on the phone | The firewall is blocking it. Redo Step 5 and check that the network is **Private**. |
| Sync says "Offline" at home | Run `status.ps1` on the PC and check that the phone is on the home Wi-Fi, not mobile data. |
| The phone shows the certificate as text | You sent a `.pem` file. Send `rootCA.crt` instead. |

More detail on hosting: [docs/hosting.md](docs/hosting.md). Backend: [backend/README.md](backend/README.md).
