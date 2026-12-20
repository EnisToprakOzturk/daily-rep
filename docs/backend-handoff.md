# Backend contract: what the frontend needs

Since 2026-12-19 Claude builds `backend/` as well as the frontend, on **SQLite** instead of Postgres (see `docs/superpowers/specs/2026-12-19-backend-export-import-design.md`). This document is still the contract between the two halves: change it **here first**, then in code.

## Status

B1, B2, B3 and B5 are built (`backend/`, 38 pytest cases: `cd backend; uv run pytest`). B4 was removed: the phone exports.

## Backend stack
FastAPI · SQLAlchemy 2.x (Core) · Alembic · SQLite (WAL mode) · pytest + `fastapi.testclient`. Python 3.13 via uv. FastAPI runs on `127.0.0.1:8000`, Caddy proxies `/api/*` to it, and both start at sign-in (`docs/hosting.md` 7b). Migrations run automatically at startup.

---

## Pairing code (added 2026-12-20)

- [x] Every route except `GET /api/health` requires `Authorization: Bearer <code>`. The code is 32 lowercase hex characters (128 bits) in `%LOCALAPPDATA%\daily-rep\token.txt`, created on first start (`app/pairing.py`).
- [x] Missing header → 401 "This phone isn't paired…". Wrong code → 401 "The pairing code is wrong…". Both are shown as-is in the app's sync error.
- [x] Compared in constant time, and the file is read on every request, so `show-token.ps1 -New` takes effect without a restart.
- [x] The phone stores the code in meta key `sync_token` (normalized: lowercase, dashes and spaces removed) and the API client adds the header to every sync and photo request.
- [x] Caddy caps `/api/*` request bodies at 20 MB (413).

## B1: Skeleton and schema
- [x] FastAPI app with every route under the `/api` prefix. `GET /api/health` returns `{"status": "ok"}`.
- [x] SQLite tables via Alembic, **one per frontend table**, with the same names and columns:
  `exercises, routines, routine_exercises, workout_sessions, set_logs, habits, habit_logs, daily_logs`
  (Column lists are in `docs/superpowers/specs/2026-11-11-daily-rep-frontend-design.md` → Data model. Exact TS types: `frontend/src/db/types.ts` once Task 2 is done.)
- [x] Every table has:
  - `id TEXT PRIMARY KEY` (a UUID). **The client generates it. Never create IDs server-side.**
  - `updated_at TEXT NOT NULL`, which the client sets and the server uses for last-writer-wins.
  - `deleted_at TEXT NULL`
  - `server_updated_at TEXT NOT NULL` plus an index. **Server-only. Never sent to the client.**
  - Timestamps are stored as ISO-8601 UTC with milliseconds and `Z` (`2026-11-11T17:42:10.000Z`), normalized on the way in, so text order equals time order.
- [x] Constraints: `UNIQUE(habit_id, date)` on `habit_logs`. `UNIQUE(date)` on `daily_logs`. `CHECK kind IN (...)`; for `habits.kind` that is `('check','workout','activity','bad')` (`'bad'` added 2026-11-15: a bad habit such as smoking; a done log means "it happened that day").
- [x] **Activity columns on `habit_logs`** (added 2026-11-12, see `docs/superpowers/specs/2026-11-12-activity-logging-design.md`). They only carry data on logs of the `activity` habit; every other log has the defaults. The client always sends all four keys.

  | Column | Type | Default |
  |---|---|---|
  | `note` | `TEXT NOT NULL` | `''` (activity name, ≤ 60 chars) |
  | `duration_minutes` | `INTEGER NULL` | `NULL` (1–1439) |
  | `distance_m` | `INTEGER NULL` | `NULL` (whole meters, 1–1,000,000) |
  | `distance_unit` | `TEXT NULL` | `NULL` (`'km'` or `'m'`, display only) |

  Add `CHECK (distance_unit IN ('km','m'))` and `CHECK ((distance_m IS NULL) = (distance_unit IS NULL))`.
  - **Deterministic ids (no server change needed):** `habit_logs.id` is a UUIDv5 derived from `(habit_id, date)` and `daily_logs.id` is a UUIDv5 derived from `date` (`frontend/src/db/ids.ts`). Two offline devices that log the same habit and day, or the same day's sleep/note, therefore send the *same* id, and the normal upsert by `id` with last-write-wins resolves them. They are ordinary UUIDs, so the column type and upsert are unchanged. Keep both unique constraints as a safety net: a violation still means a real bug (e.g. a legacy random-id row), and the client reuses such rows rather than creating a second one.
- [x] **`workout_sessions.paused_seconds INTEGER NOT NULL DEFAULT 0`** (added 2026-11-15, see `docs/superpowers/specs/2026-11-15-workout-tweaks-and-bad-habits-design.md`). Total seconds the workout was paused, `CHECK (paused_seconds >= 0)`. The client always sends it. A workout's length is `ended_at - started_at - paused_seconds`.
- [x] **`exercises.weight_kg REAL NULL` and `set_logs.weight_kg REAL NULL`**, both `DEFAULT NULL` (added 2026-11-16, see `docs/superpowers/specs/2026-11-16-weighted-exercises-design.md`). `CHECK (weight_kg >= 0)`. On `exercises` it's the current/default weight, and `NULL` means an unweighted exercise. On `set_logs` it's the weight used for that set. `0` is a real value (a bodyweight set), not the same as `NULL`. Returned as a JSON number.
- [x] **`exercises.per_side BOOLEAN NOT NULL DEFAULT 0` and `set_logs.right_duration_seconds INTEGER NULL`** (added 2026-12-19, migration 0002, see `docs/superpowers/specs/2026-12-19-per-side-and-auto-end-holds-design.md`). `per_side` means reps/seconds count each side. `right_duration_seconds` is the right side of a per-side timed set; `duration_seconds` is then the left side. Both are optional in a push, so an older phone still syncs.
- [x] **No FK constraints.** A sync batch can arrive in any order (a `set_log` before its `workout_session`), and the parent can be soft-deleted.
- [x] Pydantic models mirror `types.ts` one-to-one.

**Done:** the app runs `alembic upgrade head` at startup, and `curl http://127.0.0.1:8000/api/health` returns ok.

## B2: `POST /api/sync` (the critical one)
Request:
```json
{
  "last_synced_at": "2026-11-10T18:00:00.000Z",
  "changes": {
    "set_logs": [{"id":"7c1…","session_id":"a3…","exercise_id":"e9…","routine_exercise_id":"r2…",
                  "set_number":2,"target_reps":10,"target_seconds":null,"reps":8,
                  "duration_seconds":null,"rest_taken_seconds":95,"weight_kg":12.5,
                  "completed_at":"2026-11-11T17:42:10.000Z",
                  "updated_at":"2026-11-11T17:42:10.000Z","deleted_at":null}],
    "habit_logs": [ … ]
  }
}
```
Response `200`:
```json
{ "server_time": "2026-11-11T19:00:00.123Z",
  "changes": { "exercises": [ … ], "habits": [ … ] } }
```
Rules:
1. **One DB transaction for the whole request.** If anything fails, roll back and return 4xx/5xx with `{"detail": "readable reason"}`.
2. Upsert by `id`: `INSERT … ON CONFLICT (id) DO UPDATE … WHERE excluded.updated_at > table.updated_at`. **An older `updated_at` never overwrites a newer one.** Every write sets `server_updated_at = server_time`.
3. Take `server_time` once, right after `BEGIN IMMEDIATE`. It is strictly greater than every earlier one, even if the PC clock steps back (`app/clock.py`). Compute the response from rows with `server_updated_at > last_synced_at`, excluding the rows written in this same request. With `last_synced_at = null`, return **every** row.
4. Include soft-deleted rows (`deleted_at` set). Never hard-delete.
5. Unknown table names lead to `422`. Unknown or extra columns lead to `422`.
6. Timestamps go out as ISO-8601 UTC with `Z`.

**Done when these pytest cases pass:**
- [x] A first sync with `null` returns all rows.
- [x] Pushing the same payload twice is idempotent (no duplicates).
- [x] An older `updated_at` doesn't overwrite a newer one.
- [x] Rows pushed in a request aren't echoed back in its response.
- [x] An invalid row returns 422, and **nothing** from that batch is written.
- [x] A `set_log` whose session isn't stored yet is accepted.
- [x] A soft-deleted row comes back with `deleted_at`.

## B3: Photos
- `PUT /api/exercises/{id}/photo` with the raw `image/jpeg` body (≤ 2 MB) returns `204`. Store it on disk (`%LOCALAPPDATA%\daily-rep\photos\{id}.jpg`); the DB only has `has_photo`.
- `GET /api/exercises/{id}/photo` returns `200 image/jpeg`, or `404 {"detail": "No photo"}`.
- When a sync sets `exercises.has_photo = false` (and that row wins last-writer-wins), delete the file.
- Over 2 MB → `413`, other content type → `415`, an id that isn't a UUID → `422`.
- [x] Tests: PUT then GET round-trips the bytes. GET for an unknown id is 404. `has_photo=false` removes the file.

## B4: removed (2026-12-19)
Export now happens on the phone, so it works away from home: Excel for reading and JSON for AI chats (spec `docs/superpowers/specs/2026-12-19-backend-export-import-design.md`). The old contract is in git history (`git show c386c0a:docs/backend-handoff.md`).

## B5: Running at home
- [x] uvicorn on `127.0.0.1:8000`; Caddy (`frontend/Caddyfile`) serves the app and proxies `/api`. Both start at sign-in via Task Scheduler (`backend/scripts/install-autostart.ps1`).
- [x] Permanent name: `<pc-name>.local`.
- Data lives in `%LOCALAPPDATA%\daily-rep` (override: `DAILYREP_HOME`): `data/`, `photos/`, `backups/` (daily snapshot, newest 14), `logs/`.

## Conventions we share
- Errors: `{"detail": "…"}` (FastAPI default), always meaningful text.
- Logs: `[DEBUG] <timestamp> <function>: …` on both sides, so a sync can be traced end to end.
- Contract changes: update this document plus `types.ts` plus `backend/app/schemas.py` and an Alembic migration in the same change.
