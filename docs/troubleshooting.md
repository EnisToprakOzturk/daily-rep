# Troubleshooting

**Start here:** double-click `setup.cmd` again. It skips what already works and repairs the rest. To see what's wrong without changing anything, double-click `backend\scripts\status.ps1`.

## Phone-only (the github.io app)

| Problem | Fix |
|---|---|
| The app is empty after adding it to the Home Screen | The Home Screen app has its own storage: data you entered in Safari or another browser tab doesn't move into it. If you have a backup, open Settings → **Restore from backup**. From now on, only use the Home Screen icon. |
| The install guide ("Add Daily Rep to your Home Screen") shows inside the app | You opened it in the browser, not from the Home Screen. Close the browser tab and tap the Daily Rep icon on your Home Screen. |
| "This backup is from a newer version of Daily Rep. Open the app once so it updates, then try again." | The backup was made by a newer app than the one on this phone. Close the app fully, open it again (it updates itself when online), then restore again. |
| "That isn't a Daily Rep backup file." | Pick the file named `daily-rep-backup-<date>.json`. Exports from **Share JSON file** or Excel can't be restored. |
| Restored the wrong file | Settings → **Undo last restore** puts back what was on the phone before your first restore (for 14 days, or until your next Back up). |
| "Finish or end the workout first." when restoring | End or finish the workout, then restore. |

## On the PC

| Problem | Fix |
|---|---|
| "Windows protected your PC" or a security warning when opening `setup.cmd` | Windows marks downloaded ZIPs. Click **More info → Run anyway**. Or, before unzipping: right-click the ZIP → Properties → tick **Unblock** → OK. |
| Setup: "winget is missing" | Install **App Installer** from the Microsoft Store, then run setup again. |
| Setup: "Run setup in a normal window" | Don't right-click "Run as administrator". Double-click `setup.cmd`; it asks for admin rights itself. |
| Setup: "firewall rule was not created" | You said No to the admin prompt. Run setup again and choose **Yes**. |
| Setup: "'caddy' is still not found" (or mkcert, uv, node) | Close the window and run setup again. A new window sees newly installed tools. |
| Setup: "… wasn't installed through winget, so setup can't update it" | That tool was installed another way, for example Node.js from nodejs.org, or an older Node line such as `OpenJS.NodeJS.20`. Uninstall it (Settings → Apps), then run setup again: it installs the current version through winget, and keeps it updated from then on. |
| Setup: "Couldn't update …, carrying on with the installed version" | Usually you're offline, or the program was busy. The app still works. Run setup again later. |
| Setup: "The backend didn't start" | Open `%LOCALAPPDATA%\daily-rep\logs\backend.log`. The last lines say why. |
| Status: "DAILYREP_HOST is not set" | Run `setup.cmd` again. |
| Status: network "is Public" | Run `setup.cmd` again and answer **y** when it asks to set the network to Private. |
| Status: "Backend health: not reachable" | Run `backend\scripts\start.ps1`. If that doesn't help, check the log above. |
| Setup: "Couldn't download the newest version" | You changed project files yourself, or you're offline. Setup carries on with the version you have. To get updates again, undo your changes (`git status` shows them). |
| Status: "Last update check … failed" | The new version didn't build or start, so the PC went back to the one you had; nothing to do. It tries again when a newer version comes out. Details: `%LOCALAPPDATA%\daily-rep\logs\update.log`. |
| Status: "… needs_setup" | That version needs setup steps. Double-click `setup.cmd`. |
| Status: "Last update check … dirty" | You changed project files yourself, so auto-update leaves the folder alone. Undo your changes (`git status` shows them). |

## On the phone

| Problem | Fix |
|---|---|
| "Not private" / certificate warning on the app | The certificate isn't fully trusted. iPhone: Settings → General → About → **Certificate Trust Settings** → turn it on. Android: install it again under "CA certificate". |
| The certificate opens as text instead of installing | iPhone: open the link in **Safari**. Android: install it from Settings ("CA certificate"), not by tapping the download. |
| "Profile Downloaded", but nothing in VPN & Device Management | Install it within a few minutes of downloading. If you waited too long, download it again. |
| Safari can't find `mypc.local` | Check that the phone is on the home Wi-Fi, not mobile data. Restart the Wi-Fi on the phone. |
| Android can't find `mypc.local` | Many Android phones can't use `.local` names. Add the PC's IP. In a Command Prompt in the project folder, run `setup.cmd -AddAndroidIp`, then set up the Android phone with the IP. Phones you've already set up aren't affected. |
| It works on the PC but not on the phone | Run `status.ps1`. A "Public" warning means the firewall blocks phones. Fix it as above. |
| Sync failed: "isn't paired" / "code is wrong" | Settings → Sync → enter the code from `backend\scripts\show-token.ps1`. |
| Sync says "Offline" at home | Run `status.ps1` on the PC, and make sure the phone is on the home Wi-Fi. |
| The app opens empty after changing the PC's address | The phone keeps its data per address. Change `DAILYREP_HOST` back to the old address and run `backend\scripts\start.ps1`. |
