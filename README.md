# Daily Rep

A workout and habit tracker for your phone. No accounts, no cloud, no subscriptions: your data lives only on your own devices. It's free and open source.

## What it does

- **Today:** tick habits, log activities, sleep and notes, and track bad habits. Shows streaks and a weekly workout goal (4 days; change it in Settings).
- **Routines:** build routines, each with its own weights, and run workouts with rep sets, timed holds, per-side moves, weights, supersets, a rest timer with beeps, pause, skip, swap and undo.
- **Starter moves and example routines:** a new app opens with 38 common moves, each showing the muscles it works, and six routines for home or the gym to add with one tap.
- **Muscle map:** tap a muscle to find moves for it, see what a routine covers and misses, and see what you trained after a workout.
- **History and Progress:** week, month and year views, plus best sets and weight over time for each exercise.
- **AI coach:** send your training to any AI chat, ask for a review or a new plan, and import the routines it writes in two taps. [How it works ↓](#plan-your-training-with-ai)
- **Share a routine:** open one and tap **Share** to send it to a friend as a message with a link. They copy the message and tap **Paste a routine** on their Routines screen. Your weights and notes are never sent.
- **Share a workout or your progress:** tap **Share** on a finished workout or on a move's progress page, swipe to the picture you like and send it.
- **Settings:** habits, backup and restore, export (Excel or JSON), importing routines, and sync (PC setup only).

---

## Use it on your phone (recommended)

Open **https://enistoprakozturk.github.io/daily-rep/** on your phone and add it to the Home Screen. That's all: no PC, no setup. Your data stays on the phone, and the app works offline, at the gym and in airplane mode.

### Add it to the Home Screen
**iPhone / iPad (Safari):**
1. Tap **Share**
2. **Add to Home Screen**
3. Open Daily Rep from your Home Screen

**Android (Chrome):**
1. Tap **⋮**
2. **Add to Home screen** or **Install app**
3. Open Daily Rep from your Home Screen

> ⚠️ **Always open it from the Home Screen icon.** On iPhone, the Home Screen app and Safari keep separate data, and Safari can delete a website's data after 7 days without a visit.

> **Still seeing the old green icon?** iPhones keep the icon an app was added with. You can leave it: everything works the same. To change it you have to remove the app and add it again, and **removing it deletes the data on that phone**. Phone-only: **Back up** first, check that the file really is in iCloud Drive or Google Drive, remove the old app, then **Restore from backup** in the new one. PC setup: sync first, then pair again.

### Back up once a week
Your data is only on the phone, so a lost or broken phone loses it unless you have a backup.

Settings → **Back up** → save the file to **iCloud Drive** or **Google Drive**, not only on the phone. The app reminds you on Today when your last backup is a week old.

### New phone
Open the link, add it to the Home Screen, then Settings → **Restore from backup** and pick your newest backup file. Restore replaces everything on that phone; if it was the wrong file, **Undo last restore** puts back what was there before your first restore. Undo lasts 14 days, or until your next **Back up**, so check your data before backing up again.

### Moving from the PC setup to phone-only
1. In the PC version of the app (your current Home Screen icon): Settings → **Back up**, and save the file to iCloud Drive or Google Drive.
2. Open the link above, add it to the Home Screen, then Settings → **Restore from backup** and pick that file.
3. Check your history is there, then remove the old icon.

---

## For advanced users: run it on your PC

Run Daily Rep from **your own Windows PC** instead. What it adds: backups happen by themselves (the PC keeps a second copy and 14 days of daily backups, so there's no weekly Back up to remember), and more than one of your phones can share the same data. It takes about 10 minutes to set up, and the PC has to be on your home Wi-Fi.

```
 Phone (iPhone / Android)               Windows PC at home
 ┌────────────────────────┐  Wi-Fi  ┌──────────────────────────┐
 │ Daily Rep app          │ ──────► │ serves the app           │
 │ works offline, anywhere│ ◄────── │ keeps a copy + backups   │
 └────────────────────────┘  sync   └──────────────────────────┘
```

Your data lives on the phone, so the app works at the gym and in airplane mode. When the phone is back on your home Wi-Fi, it syncs to the PC, which keeps a second copy and 14 days of backups.

> One PC holds **one person's** data. Your own phones can share it. Someone else should run their own copy on their own PC.

### Set up the PC (about 10 minutes)

**You need:** Windows 10 or 11, and a phone on the same Wi-Fi.

1. **Download** this project: green **Code** button → **Download ZIP**, then unzip it. Or use `git clone`.
2. **Double-click `setup.cmd`.** It's the only file you need, and it does everything else:
   - installs the tools it needs
   - picks your PC's address, and asks you to confirm it
   - creates the HTTPS certificate
   - opens the firewall (Windows asks once for admin rights)
   - builds the app and starts it, now and every time you sign in
   - shows your **pairing code**

When it finishes, it prints two lines like these. Leave the window open:

```
iPhone:   https://mypc.local/rootCA.crt   then   https://mypc.local
Pairing code:  3f9a-0c41-…
```

> 💡 **Android phones:** when setup asks "Add this IP for Android phones?", answer **y**. Then, in your router, reserve that IP for the PC (it's called a *DHCP reservation*) so it never changes.

> ⚠️ **Keep the address forever.** Phones store their data under it. If it changes, the app opens empty.

---

### Set up a phone (about 3 minutes)

Use the address that setup showed for your kind of phone. If you closed the window, run `backend\scripts\show-token.ps1` to see the pairing code again.

#### iPhone / iPad: use Safari
1. Open `https://<address>/rootCA.crt`. Safari warns that the site isn't private: tap **Show Details → visit this website**, then **Allow** the download. *(This happens only once: the phone doesn't trust your PC yet.)*
2. Go to Settings → General → **VPN & Device Management** → the mkcert profile → **Install**.
3. Go to Settings → General → About → **Certificate Trust Settings** and turn on the mkcert root.
4. Open `https://<address>`, then tap Share → **Add to Home Screen**.

#### Android: use Chrome
1. Open `https://<address>/rootCA.crt`. Tap **Advanced → Proceed**, and the file downloads.
2. Go to Settings → search **"CA certificate"** → **Install anyway** → pick `rootCA.crt`.
3. Open `https://<address>`, then tap ⋮ → **Install app**.

#### Then, on both
Open the app from the Home Screen → Settings (cog) → **Sync**. Type the pairing code (dashes and capitals don't matter), then tap **Pair**. Done: it syncs straight away.

### Day to day

| | |
|---|---|
| Away from home | Nothing to do. It works offline and syncs when you're back. |
| PC restarted | Nothing to do. It starts when you sign in. |
| Get the newest version | Nothing to do. The PC updates the app itself every day at 04:00 (and 10 minutes after you sign in), and phones follow the next time they open it. If an update fails it goes back to the version you had. To turn this off: `setup.cmd -NoAutoUpdate` (`-AutoUpdate` turns it back on). |
| Security fixes for the tools | Double-click **`setup.cmd`** again, say once a month, or when `backend\scripts\status.ps1` says a new version needs setup. It updates the tools the app runs on (Caddy, Node.js, uv, mkcert). *(ZIP download: no auto-update; get the new ZIP and run `setup.cmd` in it.)* |
| Something's wrong | Double-click **`setup.cmd`** again (it repairs), or see **[Troubleshooting](docs/troubleshooting.md)** |
| New phone, or lost one | **[Security](docs/security.md)** → "Lost a phone" |

**Learn more:** [AI guide](docs/ai.md) · [Troubleshooting](docs/troubleshooting.md) · [Security](docs/security.md) · [Manual setup and backups](docs/hosting.md) · [Backend](backend/README.md)

---

## Plan your training with AI

Get a training review or a new plan from any AI chat, then import it straight into the app.

1. **In the app:** Settings → Your data → **Copy for AI**. This copies your exercises, routines and last 8 weeks of workouts, plus instructions for the AI.
2. **In an AI chat:** paste it, then ask, for example:
   - *"Review my last 8 weeks. What should I change?"*
   - *"Make me a 3-day plan with my exercises, 45 minutes max."*
   - *"Add 2.5 kg where I hit all my reps."*
3. **Copy the AI's whole reply.**
4. **In the app:** Settings → **Import routines** → paste → **Check** → review → **Import**.

Imported routines are always added as **new** routines, so nothing you have is overwritten. You can match unfamiliar exercise names to ones you already have.

More prompts, privacy notes and fixes for import errors: **[AI guide](docs/ai.md)**.

---

**Rollback (for the maintainer):** [docs/rollback.md](docs/rollback.md)

## License

[GPL-3.0-or-later](LICENSE). You're free to use, change and share Daily Rep. If you share a changed version, it has to stay open source under the same licence.
