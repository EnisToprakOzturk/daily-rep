# Backend (SQLite), export and import: design

Date: 2026-12-19 · Status: approved by owner 2026-12-19

## Intent

The iPhone is currently the only copy of all workout and habit history. The owner never wants that history to be lost, and wants the best app experience, not a Postgres practice project (they will practise Postgres elsewhere). Claude now builds the backend as well as the frontend.

Two more needs come with this:
- **Talk to Claude about training.** The owner wants to paste their routines and numbers into a Claude chat ("this is my routine and numbers, update my workout"), and paste the plan Claude sends back into the app.
- **Read their own data** in a human-friendly file (Excel).

## Goals

1. A full second copy of all data on the owner's Windows PC, kept up to date automatically whenever the phone is home and the app is opened.
2. A new or wiped phone gets everything back by syncing.
3. Export from the phone, with or without the PC: **Excel** for reading, **JSON** for Claude.
4. Import routines from a Claude chat by pasting JSON.

## Non-goals

- Reaching the PC away from home. `<pc-name>.local` stays home-Wi-Fi only; the app keeps working offline and catches up next time.
- A native iOS app (needs a Mac and/or $99/yr; the PWA stays).
- Full-backup **restore from JSON**. Restore is done by sync. JSON import only adds routines (and the exercises they need).
- Importing workout history, habits or daily logs.
- Per-side reps (#6), the progress page (#3), muscle maps and movement images (#5): separate designs. The JSON format reserves room for per-side reps (see "Versioning").

## Anti-goals (failure even if it "works")

- Any import that silently overwrites or deletes an existing routine, exercise or history.
- An import that silently splits an exercise's history because of a name typo.
- A backend the owner has to remember to start.
- Any paid tool or account.

## Constraints

- Free and open source only. Native Windows, no WSL/Docker.
- Existing sync contract (`docs/backend-handoff.md` B2) and photo contract (B3) are kept, so the frontend sync client needs no protocol change.
- Hostname `<pc-name>.local` is permanent (iOS keys the app's data to it).
- Owner preferences: TDD, explicit errors with readable messages, `[DEBUG] <timestamp> <function>:` logs, comments explain why.

## Approaches considered (owner picked the ✅ ones)

**Where the second copy lives**
- A. FastAPI + Postgres + sync (the old plan). Heavy service to run; Postgres only mattered for practice.
- ✅ **B. FastAPI + SQLite + the same sync.** One database file, no database service, one small Python process.
- C. No server; the phone saves JSON backups to iCloud Drive with reminders. Depends on the owner remembering; a PWA can't save files in the background.

**Backend code:** ✅ FastAPI + SQLAlchemy 2 + Alembic + SQLite (schema changes upgrade data safely) vs. plain `sqlite3` (hand-written migrations, error-prone as tables grow).

**Auto-start:** ✅ Windows Task Scheduler, at sign-in, for both the backend and Caddy (built in) vs. NSSM services (extra tool, unmaintained, not needed on a single-user PC). The owner agreed the backend may start with Windows (it was "off by default" only for Postgres).

**Excel on the phone:** ✅ `write-excel-file` (MIT, small, write-only, loaded only on export) vs. ExcelJS (10× bigger, reading not needed) vs. SheetJS (current releases not on npm).

**What import does to an existing routine:** ✅ **always adds a new routine** (owner's choice) vs. replace in place vs. per-routine preview with replace/add.

## Design

### 1. Backend

```
 iPhone (offline-first, Dexie)
   │ POST /api/sync, PUT/GET /api/exercises/{id}/photo
   ▼  https://<pc-name>.local  (Caddy, started at sign-in)
 FastAPI on 127.0.0.1:8000 (started at sign-in)
   └── backend/data/daily-rep.sqlite3   + backend/photos/{id}.jpg
       └── backend/backups/  (daily snapshot, last 14 kept)
```

- **Schema:** the 8 tables of B1 with every column in `frontend/src/db/types.ts` (including `weight_kg`, `paused_seconds`, activity columns, `habits.kind 'bad'`), plus `server_updated_at`. Same unique and CHECK constraints as B1, written for SQLite. No foreign keys (rows arrive in any order). Created by an Alembic migration.
- **SQLite specifics:**
  - Timestamps stored as ISO-8601 UTC text with milliseconds and `Z`, so text order equals time order.
  - `weight_kg` stored as REAL, returned as a JSON number.
  - Each sync runs in `BEGIN IMMEDIATE` (one writer at a time). `server_time` is taken once at the start, and every row written in that request gets exactly that value as `server_updated_at`. Each new `server_time` must be strictly greater than the last one issued (bump by 1 ms if the clock hasn't moved or went backwards). This keeps rule 3 of B2 ("rows with `server_updated_at > last_synced_at`, excluding this request's own writes") correct.
  - WAL mode on, so a read during a write doesn't fail.
- **Endpoints:** `GET /api/health`, `POST /api/sync` (B2, all rules and pytest cases unchanged), `PUT/GET /api/exercises/{id}/photo` (B3 unchanged). The server-side **export (B4) is dropped**; the phone exports.
- **Daily snapshot (Claude's call):** once a day, on the first sync of the day, the backend copies the database with SQLite's online backup API to `backend/backups/daily-rep-YYYY-MM-DD.sqlite3` and keeps the newest 14. This protects against a bad write or a corrupted file, which a single live file would not.
- **Logs:** `[DEBUG] <timestamp> <function>: …` to `backend/logs/` (rotating) and the console.
- **Auto-start:** a PowerShell script registers two Task Scheduler tasks at sign-in, running hidden: `uv run uvicorn …` for the backend and `caddy run` for Caddy. Also `start`/`stop`/`status` scripts. `docs/hosting.md` gets the steps.
- The existing `backend/` skeleton (`main.py` with the health route) is restructured into this layout; the health route is kept.

### 2. Making sure syncs actually happen (Claude's call)

Today the app syncs at launch, after a saved workout, and from Settings. An installed iOS web app often resumes instead of relaunching, so launch-time sync can go days without running. Add:
- Sync when the app comes back to the foreground (`visibilitychange`), at most once per 5 minutes.
- A small notice on Today when the last successful sync is more than 7 days old: "Not backed up for 9 days. Open the app at home with the PC on." It disappears after the next successful sync.

A failed sync away from home stays silent as it is now.

### 3. Export (Settings → Export data), all on the phone

**Excel** (`daily-rep-YYYY-MM-DD.xlsx`), one sheet per table, with the columns already agreed for B4: `Daily`, `Habits`, `Workouts`, `Sets`, `Activities`. Same rules as B4: no ids or sync columns, no deleted rows, only finished workouts, dates in the phone's time zone, "Quick workout" for workouts with no routine, `swapped` on sets. Sets also gains `weight_kg`. Handed to the iOS share sheet (`navigator.share` with a file); if sharing files isn't supported, downloaded instead.

**JSON for Claude**, copied to the clipboard by a **Copy for Claude** button (also offered as a file via the share sheet). Format, version 1:

```json
{
  "format": "daily-rep/1",
  "instructions_for_claude": "This is my training data from my workout app. … When you suggest a new or changed plan, reply with ONE JSON object in this format: {\"format\":\"daily-rep/1\",\"routines\":[…]} … Use the exact exercise names below for exercises I already have.",
  "exported_at": "2026-12-19T10:00:00Z",
  "tz": "Europe/Istanbul",
  "exercises": [
    { "name": "Pull-up", "kind": "reps", "weight_kg": 20, "notes": "" },
    { "name": "Plank", "kind": "time", "weight_kg": null, "notes": "" }
  ],
  "routines": [
    { "name": "Pull Day", "exercises": [
      { "exercise": "Pull-up", "sets": 3, "reps": 8, "seconds": null, "rest_seconds": 90, "superset": null }
    ] }
  ],
  "history": [
    { "date": "2026-12-18", "routine": "Pull Day", "duration_minutes": 46, "sets": [
      { "exercise": "Pull-up", "set": 1, "reps": 8, "seconds": null, "weight_kg": 20 }
    ] }
  ]
}
```

- `history` covers finished workouts from the last 8 weeks. No habits, sleep or notes: they are not needed for training advice.
- No ids anywhere. Exercises are referenced by name.
- `superset`: routine items with the same non-null label (e.g. `"A"`) form one superset, mapped to and from `superset_group`.
- `instructions_for_claude` contains the full import format (the fields under "Import" below) and the rules, so the other chat needs no explanation. Exact wording is the builder's.

### 4. Import (Settings → Import routines)

1. A text box: paste Claude's reply. Text around the JSON (a sentence, markdown fences) is ignored: everything from the first `{` to the matching last `}` is parsed.
2. **Validation.** Nothing is saved if any check fails, and the first problems are listed in plain words, e.g. `Routine "Pull Day", exercise 2: sets must be a whole number from 1 to 20`. Checks:
   - `format` is `"daily-rep/1"`.
   - At least one routine. Each has a non-empty `name` and at least one exercise.
   - Each item: `exercise` (non-empty name); `sets` 1–20; exactly one of `reps` (1–999) or `seconds` (1–3600); `rest_seconds` 0–900, default 90 when missing; `superset` a string or null; optional `weight_kg` 0–1000 or null.
   - The same exercise can't be given two different weights in one import.
   - Unknown fields are ignored (lenient towards Claude), but listed as a warning on the confirm screen.
3. **Confirm screen:**
   ```
   Import 1 routine?
   Pull Day  →  saved as "Pull Day (Dec 19)"
   New exercises (2):  Face pull  [Use existing ▾]
                       Pull ups   [Use existing ▾]
   Weight changes:     Pull-up 20 → 22.5 kg
   [Cancel]  [Import]
   ```
   - Exercise names match existing live exercises ignoring case and surrounding spaces.
   - Each unmatched name is created as a new exercise unless the owner picks an existing one from the dropdown. That stops a typo ("Pull ups" vs "Pull-up") from splitting history. A new exercise's `kind` is `reps` if its items use `reps`, `time` if they use `seconds`, and `weight_kg` comes from the import (null if absent).
   - For an existing exercise, a missing or `null` `weight_kg` means "no change" (Claude's call: Claude leaving the field out must never wipe a weight). A `weight_kg` that differs from the existing exercise's weight is listed and, on Import, becomes that exercise's weight everywhere (one weight per exercise, as decided 2026-11-16).
   - If an item uses `seconds` for an existing `reps` exercise (or the reverse), the confirm screen shows an error for that line and Import is disabled.
4. **Saving:** one Dexie transaction. Every imported routine is **new**. Its name is `<name> (<Mon D>)`, with `, 2`, `, 3` added if that name exists already. Routines are added after the existing ones in Claude's order. Rows are marked dirty so the next sync copies them to the PC. Afterwards the app goes to Routines and shows "Imported 1 routine".

### Versioning

`format: "daily-rep/1"` lets the app read older versions after a change. Per-side reps will add an optional field (e.g. `"per_side": true`); a version-1 file without it stays valid.

## Docs to update in the same work

- `docs/backend-handoff.md`: becomes the backend contract owned by Claude. SQLite instead of Postgres, B4 removed, the owner's B1 health tick kept.
- `docs/hosting.md`: auto-start and the backup folder.
- `frontend/src/db/types.ts` unchanged (no new columns).

## Left to the builder

- Module layout inside `backend/` and inside the frontend (an `exportService` / `importService` in `AppServices`, matching the existing dependency-injection pattern).
- Exact `instructions_for_claude` wording, sheet column widths and formats, and copy text.
- How Task Scheduler runs the processes hidden.
- Test layout: pytest for the backend (all B2/B3 cases plus SQLite-specific ones: strictly increasing `server_time`, snapshot rotation), Vitest for export/import (round trip: export → import yields equivalent routines; every validation message; no overwrites; name suffixing).
