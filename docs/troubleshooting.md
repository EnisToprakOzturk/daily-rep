# Troubleshooting

**Start here:** double-click `backend\scripts\status.ps1`. It checks the server, the address and your network, and says what's wrong. Still stuck? Run `setup.cmd` again. It skips what already works and repairs the rest.

## On the PC

| Problem | Fix |
|---|---|
| "Windows protected your PC" or a security warning when opening `setup.cmd` | Windows marks downloaded ZIPs. Click **More info → Run anyway**. Or, before unzipping: right-click the ZIP → Properties → tick **Unblock** → OK. |
| Setup: "winget is missing" | Install **App Installer** from the Microsoft Store, then run setup again. |
| Setup: "Run setup in a normal window" | Don't right-click "Run as administrator". Double-click `setup.cmd`; it asks for admin rights itself. |
| Setup: "firewall rule was not created" | You said No to the admin prompt. Run setup again and choose **Yes**. |
| Setup: "'caddy' is still not found" (or mkcert, uv, node) | Close the window and run setup again. A new window sees newly installed tools. |
| Setup: "The backend didn't start" | Open `%LOCALAPPDATA%\daily-rep\logs\backend.log`. The last lines say why. |
| Status: "DAILYREP_HOST is not set" | Run `setup.cmd` again. |
| Status: network "is Public" | Run `setup.cmd` again and answer **y** when it asks to set the network to Private. |
| Status: "Backend health: not reachable" | Run `backend\scripts\start.ps1`. If that doesn't help, check the log above. |
| Update: "git pull failed" | You downloaded a ZIP, not a git clone, or changed files yourself. Download the new ZIP and run `setup.cmd` in it, keeping the **same address**. Your data isn't in the project folder, so nothing is lost. |

## On the phone

| Problem | Fix |
|---|---|
| "Not private" / certificate warning on the app | The certificate isn't fully trusted. iPhone: Settings → General → About → **Certificate Trust Settings** → turn it on. Android: install it again under "CA certificate". |
| The certificate opens as text instead of installing | iPhone: open the link in **Safari**. Android: install it from Settings ("CA certificate"), not by tapping the download. |
| "Profile Downloaded", but nothing in VPN & Device Management | Install it within a few minutes of downloading. If you waited too long, download it again. |
| Safari can't find `mypc.local` | Check that the phone is on the home Wi-Fi, not mobile data. Restart the Wi-Fi on the phone. |
| Android can't find `mypc.local` | Many Android phones can't use `.local` names. Add the PC's IP. In PowerShell, in the project folder, run `powershell -ExecutionPolicy Bypass -File setup.ps1 -AddAndroidIp`, then set up the Android phone with the IP. Phones you've already set up aren't affected. |
| It works on the PC but not on the phone | Run `status.ps1`. A "Public" warning means the firewall blocks phones. Fix it as above. |
| Sync failed: "isn't paired" / "code is wrong" | Settings → Sync → enter the code from `backend\scripts\show-token.ps1`. |
| Sync says "Offline" at home | Run `status.ps1` on the PC, and make sure the phone is on the home Wi-Fi. |
| The app opens empty after changing the PC's address | The phone keeps its data per address. Change `DAILYREP_HOST` back to the old address and run `backend\scripts\start.ps1`. |
