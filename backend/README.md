# daily-rep backend

FastAPI + SQLAlchemy Core + Alembic + SQLite (WAL), Python 3.13 via uv. It keeps the second copy of the phone's data: the phone syncs to `POST /api/sync` whenever it reaches the PC. Users never run this by hand: `setup.cmd` installs it, and it starts at sign-in (`docs/hosting.md` 7b).

```powershell
uv sync                 # install
uv run pytest           # tests
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000   # run by hand
```

Layout: `app/` (routes, sync, photos, pairing, snapshots), `migrations/` (Alembic, run automatically at startup), `tests/`, `scripts/` (setup, Task Scheduler install, start, stop, status, show-token). Data (`data/`, `photos/`, `backups/`, `logs/`, `token.txt`) lives in `%LOCALAPPDATA%\daily-rep`, outside the repo; set `DAILYREP_HOME` to move it.

## How sync works

The phone is the main copy and works offline. The server stores the same 8 tables (`exercises, routines, routine_exercises, workout_sessions, set_logs, habits, habit_logs, daily_logs`), with the same names and columns as `frontend/src/db/types.ts`.

**Rows**
- The **client** makes every `id` (a UUID); the server never does. `habit_logs.id` and `daily_logs.id` are uuidv5 of their natural key (`frontend/src/db/ids.ts`), so two phones never make clashing rows for the same day.
- Every row has `updated_at` (set by the client) and `deleted_at`. Rows are only soft-deleted, never removed.
- There are no foreign keys: a batch can arrive in any order, and a parent may be soft-deleted.

**`POST /api/sync`** sends `{ last_synced_at, changes: { table: [rows] } }` and gets back `{ server_time, changes }`:
1. The whole request is one transaction. Any invalid row means 4xx with `{"detail": "readable reason"}`, and nothing from the batch is written.
2. Each row is upserted by `id`, but **only if its `updated_at` is newer** than the stored one (last writer wins). Pushing the same batch twice is harmless.
3. `server_time` is taken once, after `BEGIN IMMEDIATE`, and never goes backwards, even if the PC clock does (`app/clock.py`). The response holds rows changed since `last_synced_at`, apart from those in this request. With `null`, it holds every row.
4. Unknown tables or columns are refused (422). Timestamps are ISO-8601 UTC with `Z`.

**Photos:** `PUT /api/exercises/{id}/photo` takes a raw `image/jpeg` body (2 MB at most; 413 if larger, 415 for another type, 422 if the id isn't a UUID). `GET` on the same path returns it, or 404. Files are stored in `photos/{id}.jpg`; a sync that sets `has_photo = false` deletes the file.

**Pairing:** every route except `GET /api/health` needs `Authorization: Bearer <code>`. The code is 32 hex characters in `token.txt`, made on first start (`app/pairing.py`). It is compared in constant time and read on every request, so `show-token.ps1 -New` works without a restart. Caddy also caps `/api` request bodies at 20 MB.

**Changing the data model:** in one change, update `frontend/src/db/types.ts`, `app/schemas.py` and `app/tables.py`, and add an Alembic migration. New columns need a default, so a phone on the older app version keeps syncing.
