# Backend Handoff: What the Frontend Needs

You own `backend/`. This document is the contract. If something here doesn't work for you, tell me and we change it **here first**, then in code.

## Timeline: when I need what

```
Frontend tasks:  1──2──3──4──5──6──7──8──9──10──11──12──13──14──15──16
                                                                ▲    ▲
Backend:         B1 ─── B2 ──────────────── B3 ───────────────┘    │
                 (skeleton) (sync)          (photos)   B4 (export) │
                                                       B5 (Caddy + real-device test)
```
**I don't need anything to start.** Tasks 1–14 are fully local, and Task 15 is tested against a mock server. The real integration happens at **Task 15/16**. Order matters more than speed: B1 → B2 → B3 → B4.

## Suggested backend stack
FastAPI · SQLAlchemy 2.x · Alembic · PostgreSQL · psycopg 3 · pytest + httpx `TestClient`. Python 3.12+. FastAPI runs on `127.0.0.1:8000`, and Caddy proxies `/api/*` to it.

---

## B1: Skeleton and schema
- [x] FastAPI app with every route under the `/api` prefix. `GET /api/health` returns `{"status": "ok"}`.
- [ ] Postgres tables via Alembic, **one per frontend table**, with the same names and columns:
  `exercises, routines, routine_exercises, workout_sessions, set_logs, habits, habit_logs, daily_logs`
  (Column lists are in `docs/superpowers/specs/2026-11-11-daily-rep-frontend-design.md` → Data model. Exact TS types: `frontend/src/db/types.ts` once Task 2 is done.)
- [ ] Every table has:
  - `id UUID PRIMARY KEY`. **The client generates it. Never create IDs server-side.**
  - `updated_at TIMESTAMPTZ NOT NULL`, which the client sets and you use for last-writer-wins.
  - `deleted_at TIMESTAMPTZ NULL`
  - `server_updated_at TIMESTAMPTZ NOT NULL DEFAULT now()` plus an index. **Server-only. Never send it to the client.**
- [ ] Constraints: `UNIQUE(habit_id, date)` on `habit_logs`. `UNIQUE(date)` on `daily_logs`. `CHECK kind IN (...)`; for `habits.kind` that is `('check','workout','activity','bad')` (`'bad'` added 2026-11-15: a bad habit such as smoking; a done log means "it happened that day").
- [ ] **Activity columns on `habit_logs`** (added 2026-11-12, see `docs/superpowers/specs/2026-11-12-activity-logging-design.md`). They only carry data on logs of the `activity` habit; every other log has the defaults. The client always sends all four keys.

  | Column | Type | Default |
  |---|---|---|
  | `note` | `TEXT NOT NULL` | `''` (activity name, ≤ 60 chars) |
  | `duration_minutes` | `INTEGER NULL` | `NULL` (1–1439) |
  | `distance_m` | `INTEGER NULL` | `NULL` (whole meters, 1–1,000,000) |
  | `distance_unit` | `TEXT NULL` | `NULL` (`'km'` or `'m'`, display only) |

  Add `CHECK (distance_unit IN ('km','m'))` and `CHECK ((distance_m IS NULL) = (distance_unit IS NULL))`.
  - **Deterministic ids (no server change needed):** `habit_logs.id` is a UUIDv5 derived from `(habit_id, date)` and `daily_logs.id` is a UUIDv5 derived from `date` (`frontend/src/db/ids.ts`). Two offline devices that log the same habit and day, or the same day's sleep/note, therefore send the *same* id, and the normal upsert by `id` with last-write-wins resolves them. They are ordinary UUIDs, so the column type and upsert are unchanged. Keep both unique constraints as a safety net: a violation still means a real bug (e.g. a legacy random-id row), and the client reuses such rows rather than creating a second one.
- [ ] **`workout_sessions.paused_seconds INTEGER NOT NULL DEFAULT 0`** (added 2026-11-15, see `docs/superpowers/specs/2026-11-15-workout-tweaks-and-bad-habits-design.md`). Total seconds the workout was paused, `CHECK (paused_seconds >= 0)`. The client always sends it. A workout's length is `ended_at - started_at - paused_seconds`.
- [ ] **`exercises.weight_kg NUMERIC(6,2) NULL` and `set_logs.weight_kg NUMERIC(6,2) NULL`**, both `DEFAULT NULL` (added 2026-11-16, see `docs/superpowers/specs/2026-11-16-weighted-exercises-design.md`). `CHECK (weight_kg >= 0)`. On `exercises` it's the current/default weight, and `NULL` means an unweighted exercise. On `set_logs` it's the weight used for that set. `0` is a real value (a bodyweight set), not the same as `NULL`. Return it as a JSON number, not a string: Pydantic serializes `Decimal` as a string by default, so use `float`.
- [ ] My advice: **no FK constraints**, or at least `DEFERRABLE INITIALLY DEFERRED`. A sync batch can arrive in any order (a `set_log` before its `workout_session`), and the parent can be soft-deleted.
- [ ] Pydantic models mirror `types.ts` one-to-one.

**Done when:** `alembic upgrade head` on an empty DB creates all 8 tables, and `curl http://127.0.0.1:8000/api/health` returns ok.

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
2. Upsert by `id`: `INSERT … ON CONFLICT (id) DO UPDATE … WHERE excluded.updated_at > table.updated_at`. **An older `updated_at` never overwrites a newer one.** Every write sets `server_updated_at = now()`.
3. Capture `server_time = now()` at the **start** of the transaction, and compute the response from rows with `server_updated_at > last_synced_at`, excluding the rows written in this same request. With `last_synced_at = null`, return **every** row.
4. Include soft-deleted rows (`deleted_at` set). Never hard-delete.
5. Unknown table names lead to `422`. Unknown or extra columns lead to `422`.
6. Timestamps go out as ISO-8601 UTC with `Z`.

**Done when these pytest cases pass:**
- [ ] A first sync with `null` returns all rows.
- [ ] Pushing the same payload twice is idempotent (no duplicates).
- [ ] An older `updated_at` doesn't overwrite a newer one.
- [ ] Rows pushed in a request aren't echoed back in its response.
- [ ] An invalid row returns 422, and **nothing** from that batch is written.
- [ ] A `set_log` whose session isn't stored yet is accepted.
- [ ] A soft-deleted row comes back with `deleted_at`.

## B3: Photos
- `PUT /api/exercises/{id}/photo` with the raw `image/jpeg` body (≤ 2 MB) returns `204`. Store it on disk (`backend/photos/{id}.jpg`); the DB only has `has_photo`.
- `GET /api/exercises/{id}/photo` returns `200 image/jpeg`, or `404 {"detail": "No photo"}`.
- When a sync sets `exercises.has_photo = false`, delete the file.
- [ ] Tests: PUT then GET round-trips the bytes. GET for an unknown id is 404. `has_photo=false` removes the file.

## B4: `GET /api/export` (readable data export, also called from the app)
Agreed 2026-11-12. The export is for **people and pandas**, not for restoring the app. It contains **no ids, no `updated_at` / `deleted_at` / `server_updated_at`, and no soft-deleted rows**. Once this works, I add an **Export data** button in Settings that calls it (see "App side" below).

**Request**
```
GET /api/export?format=csv&tz=Europe/Istanbul
```
| Param | Values | Default | Notes |
|---|---|---|---|
| `format` | `csv` or `json` | `csv` | Anything else → `400 {"detail": "format must be csv or json"}` |
| `tz` | IANA zone name | `Europe/Istanbul` | The app sends the phone's zone. Dates in the export are **local dates in this zone**, because `started_at` / `completed_at` are stored in UTC. Unknown zone → `400 {"detail": "unknown time zone: <tz>"}` |

**Response**
- `format=csv`: `200`, `Content-Type: application/zip`, `Content-Disposition: attachment; filename="daily-rep-export-YYYY-MM-DD.zip"` (date = today in `tz`). The zip holds one CSV per view below, named `<view>.csv`, UTF-8 with a header row.
- `format=json`: `200`, `application/json`:
  ```json
  { "exported_at": "2026-11-12T19:00:00Z", "tz": "Europe/Istanbul",
    "views": { "v_daily": [ {…} ], "v_habit_days": [ … ], "v_sessions": [ … ], "v_sets": [ … ], "v_activities": [ … ] } }
  ```
- Errors: `{"detail": "readable reason"}`, like every other endpoint.

**The views** (live rows only; every column is listed, nothing else goes in)

| View | One row per | Columns |
|---|---|---|
| `v_daily` | day with a daily log or any habit log | `date, sleep_minutes, note, workout_done, activity, activity_minutes, activity_distance_m, activity_distance_unit` |
| `v_habit_days` | habit log | `date, habit, kind, done` (archived habits included: they are still history) |
| `v_sessions` | **finished** workout session | `date, start_time` (HH:MM local), `routine` (name, or `Quick workout` when `routine_id` is null), `duration_minutes` (`ended_at - started_at - paused_seconds`), `sets` |
| `v_sets` | set of a finished session | `date, routine, exercise, set_number, target_reps, reps, target_seconds, duration_seconds, rest_taken_seconds, swapped` (true when the set's exercise differs from its routine slot's exercise) |
| `v_activities` | done log of the `activity` habit | `date, activity` (`note`, or the habit name when empty), `duration_minutes, distance_m, distance_unit, distance_km` (`distance_m / 1000.0`, 2 decimals) |

- `activity_*` in `v_daily` come from that day's activity log; `workout_done` from that day's Workout habit log (false when there is none).
- A view can't take parameters. A simple way: run `SET LOCAL app.tz = :tz` in the request's transaction and use `(started_at AT TIME ZONE current_setting('app.tz'))::date` inside the views.
- Then pandas is just `pd.read_sql('select * from v_sets', engine)`, outside the API too.

**Done when these pytest cases pass**
- [ ] `format=csv` returns a zip with exactly the 5 CSVs above, each with the listed header row.
- [ ] `format=json` has the same 5 views and the same columns.
- [ ] No column named `id`, `*_id`, `updated_at`, `deleted_at` or `server_updated_at` appears anywhere.
- [ ] Soft-deleted rows and unfinished sessions (`ended_at IS NULL`) are left out.
- [ ] A session at 21:30Z on 11-11 is dated `2026-11-12` with `tz=Europe/Istanbul` and `2026-11-11` with `tz=UTC`.
- [ ] A quick workout shows `routine = "Quick workout"`; a swapped set has `swapped = true`.
- [ ] Bad `format` or `tz` returns 400 with a readable `detail`.

**App side (mine, built after B4 works)**
- Settings → **Export data** calls `GET /api/export?format=csv&tz=<phone zone>` and hands the zip to the iOS share sheet (Save to Files).
- Server not reachable (away from home) → "Export needs the server — connect to home Wi-Fi". A 4xx/5xx shows the `detail` text.
- The app keeps no local export of its own.

## B5: Running at home
- Run uvicorn on `127.0.0.1:8000`. Caddy (my Task 16, `frontend/Caddyfile`) serves the app and proxies `/api`.
- Pick the PC's permanent name now (`<pc-name>.local` or a DHCP-reserved IP) and tell me, because it goes into the certificate and must never change.

## Conventions we share
- Errors: `{"detail": "…"}` (FastAPI default), always meaningful text.
- Logs: `[DEBUG] <timestamp> <function>: …` on both sides, so a sync can be traced end to end.
- Contract changes: update this document plus `types.ts` plus the pydantic models in the same change.
