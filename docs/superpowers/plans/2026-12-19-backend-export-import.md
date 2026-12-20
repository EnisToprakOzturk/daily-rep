# Backend (SQLite), Export and Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep a full second copy of the phone's data on the owner's PC (FastAPI + SQLite, auto-started), and let the phone export Excel / Claude-JSON and import routines from a Claude chat.

**Architecture:** The backend implements the existing sync and photo contracts (`docs/backend-handoff.md` B2/B3) on SQLite, so the phone's sync client is unchanged. Export and import are frontend services injected through `AppServices`, working directly on Dexie, so they work away from home. Import only ever adds rows.

**Tech Stack:** Backend: Python ≥3.13 via uv, FastAPI, SQLAlchemy 2 (Core), Alembic, SQLite, pytest + `fastapi.testclient`. Frontend: React 19 + TS + Vite PWA, Dexie, Vitest + Testing Library, new dependency `write-excel-file` (MIT).

**Spec:** `docs/superpowers/specs/2026-12-19-backend-export-import-design.md`

## Global Constraints

- Free and open source only; check the license of any new dependency before installing (`write-excel-file` must be MIT).
- Native Windows, PowerShell; no WSL/Docker. Backend binds `127.0.0.1:8000`; Caddy proxies `/api/*` (unchanged `frontend/Caddyfile`).
- Git: commit after each task under the user's own identity. **No `Co-Authored-By` or any attribution trailer. Never push.**
- TDD: write the failing test first, run it, then implement.
- Logs: `[DEBUG] <timestamp> <function>: …` (frontend: `logger` in `src/lib/logger.ts`; backend: same format via `logging`). Errors carry readable messages; API errors are `{"detail": "…"}`.
- Comments explain why, not what.
- Timestamps on the wire and in SQLite: ISO-8601 UTC, milliseconds, `Z` (e.g. `2026-11-11T17:42:10.000Z`).
- JSON format id: `"daily-rep/1"`. Exercise names match ignoring case and surrounding spaces.
- Import never modifies or deletes an existing routine; imported routines are named `<name> (<Mon D>)`, then `<name> (<Mon D>, 2)`, `, 3` …
- `frontend/src/db/types.ts` does not change.

## Review Focus

1. **Claude's reply wrapped in prose or a ```json fence** → the JSON inside is still parsed (Task 9 test `extracts JSON from surrounding text and fences`).
2. **Superset items that aren't adjacent, have one member, or differ in sets** → readable error, nothing saved; the app's own editor forbids these (Task 9 test `rejects broken supersets`).
3. **Two syncs within the same millisecond, or the PC clock stepping back** → `server_time` still strictly increases so no row is skipped (Task 2 test `server_time strictly increases`).
4. **Clipboard write refused (iOS needs a user gesture; permission denied)** → the user sees "Couldn't copy. Use Share JSON file instead." rather than silent failure (Task 8 test `shows fallback when clipboard fails`).
5. **Import of a routine name that already exists with today's suffix** → gets `, 2` instead of a duplicate name (Task 10 test `suffixes names already taken`).

---

## File structure

```
backend/
  pyproject.toml            deps: fastapi[standard], sqlalchemy, alembic; dev: pytest
  alembic.ini, migrations/  env.py + versions/0001_initial.py
  app/
    config.py               Settings (paths) from env DAILYREP_HOME
    db.py                   engine factory (WAL, BEGIN IMMEDIATE), run_migrations()
    tables.py               SQLAlchemy Core metadata: the 8 tables
    timefmt.py              iso_ms(), parse_iso()
    clock.py                ServerClock: strictly increasing server_time
    schemas.py              pydantic row models + SyncRequest/SyncResponse
    sync.py                 apply_sync()
    photos.py               photo routes
    snapshots.py            take_daily_snapshot()
    logging_setup.py        [DEBUG] format, rotating file
    main.py                 create_app(), app
  tests/                    conftest.py + one test file per module
  scripts/                  install-autostart.ps1, start.ps1, stop.ps1, status.ps1
frontend/src/
  services/foregroundSync.ts        sync on return to foreground, throttled
  screens/today/BackupNotice.tsx    "Not backed up for N days"
  services/export/views.ts          the five readable tables
  services/export/excel.ts          views → .xlsx Blob (lazy write-excel-file)
  services/export/share.ts          share sheet / download fallback
  services/export/claudeJson.ts     Claude JSON + instructions text
  services/import/parse.ts          text → validated ImportDoc
  services/import/plan.ts           match names, weights, kinds; apply in one transaction
  screens/import/ImportScreen.tsx   paste → confirm → save
```

---

### Task 1: Backend skeleton, schema and migrations

**Files:**
- Modify: `backend/pyproject.toml`, `backend/main.py` (delete; replaced by `app/main.py`), `.gitignore`
- Create: `backend/app/{__init__,config,db,tables,timefmt,logging_setup,main}.py`, `backend/alembic.ini`, `backend/migrations/env.py`, `backend/migrations/versions/0001_initial.py`, `backend/tests/{conftest,test_schema,test_health}.py`

**Interfaces:**
- Produces:
  - `Settings(home: Path)` with properties `db_path = home/'data'/'daily-rep.sqlite3'`, `photos_dir = home/'photos'`, `backups_dir = home/'backups'`, `logs_dir = home/'logs'`; `get_settings() -> Settings` reads env `DAILYREP_HOME`, default the `backend/` folder.
  - `make_engine(db_path: Path) -> Engine`: creates parent dir; on connect sets `PRAGMA journal_mode=WAL`, `PRAGMA busy_timeout=5000`; uses the pysqlite recipe (`isolation_level=None` + `begin` event emitting `BEGIN IMMEDIATE`) so every `engine.begin()` takes the write lock.
  - `run_migrations(db_path: Path) -> None`: Alembic `upgrade head` programmatically.
  - `tables.metadata` and `TABLES: dict[str, Table]` keyed by the 8 names in `frontend/src/db/types.ts` `TableName`.
  - `iso_ms(dt: datetime) -> str` (UTC, `.000Z`), `parse_iso(s: str) -> datetime` (accepts `Z` or offset).
  - `create_app(settings: Settings, clock: ServerClock | None = None) -> FastAPI`; module-level `app = create_app(get_settings())`. On startup: `configure_logging(settings.logs_dir)`, `run_migrations(settings.db_path)`.
  - `configure_logging(logs_dir: Path) -> None`: format `[%(levelname)s] %(asctime)s %(funcName)s: %(message)s`, `RotatingFileHandler(logs_dir/'backend.log', maxBytes=1_000_000, backupCount=5)` + console.

- [ ] **Step 1: Write failing tests**

`tests/conftest.py`: fixture `settings(tmp_path) -> Settings(home=tmp_path)`; fixture `client(settings)` → `TestClient(create_app(settings))` used as a context manager so startup runs.

```python
def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok"}

def test_migration_creates_all_tables(settings, client):
    insp = sqlalchemy.inspect(make_engine(settings.db_path))
    assert set(insp.get_table_names()) >= {"exercises", "routines", "routine_exercises", "workout_sessions",
                                          "set_logs", "habits", "habit_logs", "daily_logs"}
    cols = {c["name"] for c in insp.get_columns("set_logs")}
    assert {"weight_kg", "routine_exercise_id", "server_updated_at", "deleted_at"} <= cols
    assert "paused_seconds" in {c["name"] for c in insp.get_columns("workout_sessions")}
    assert {"note", "duration_minutes", "distance_m", "distance_unit"} <= {c["name"] for c in insp.get_columns("habit_logs")}

def test_wal_mode(settings, client):
    with make_engine(settings.db_path).connect() as c:
        assert c.exec_driver_sql("PRAGMA journal_mode").scalar() == "wal"

def test_constraints(settings, client):  # unique habit_id+date, unique daily date, bad kind rejected
    ...  # insert two habit_logs with same (habit_id, date) → IntegrityError; habits.kind='nope' → IntegrityError;
         # distance_unit set with distance_m NULL → IntegrityError
```

- [ ] **Step 2: Run `cd backend; uv run pytest -q`** → fails (no `app` package).

- [ ] **Step 3: Implement.** `uv add sqlalchemy alembic` and `uv add --dev pytest`. Columns copy `docs/backend-handoff.md` B1 exactly, with SQLite types: `id TEXT PK`, timestamps `TEXT`, booleans `INTEGER` 0/1, `weight_kg REAL`, `server_updated_at TEXT NOT NULL` + index on each table. CHECKs from B1 (`habits.kind IN ('check','workout','activity','bad')`, `exercises.kind IN ('reps','time')`, `distance_unit IN ('km','m')`, `(distance_m IS NULL) = (distance_unit IS NULL)`, `paused_seconds >= 0`, `weight_kg >= 0`). `UNIQUE(habit_id, date)`, `UNIQUE(date)` on daily_logs. No foreign keys. Health route keeps `GET /api/health`. `.gitignore` adds `backend/data/`, `backend/photos/`, `backend/backups/`, `backend/logs/`, `__pycache__/`, `.venv/`, `.pytest_cache/`.

- [ ] **Step 4: Run `uv run pytest -q`** → all pass.

- [ ] **Step 5: Commit** `feat(backend): SQLite schema, migrations and health route`

---

### Task 2: `POST /api/sync`

**Files:**
- Create: `backend/app/{clock,schemas,sync}.py`, `backend/tests/{test_clock,test_sync}.py`
- Modify: `backend/app/main.py`

**Interfaces:**
- Consumes: Task 1 `make_engine`, `TABLES`, `iso_ms`, `parse_iso`.
- Produces:
  - `ServerClock(now: Callable[[], datetime] = utcnow)` with `next() -> str`: `iso_ms` of `max(now, last + 1 ms)`; the last value issued survives restarts by being seeded from `SELECT max(server_updated_at)` across tables at app startup (`ServerClock.seed(last: str | None)`).
  - `schemas.py`: one pydantic model per table mirroring `types.ts` (`model_config = ConfigDict(extra="forbid")`; `Literal` for kinds/units; timestamps validated by `parse_iso` and re-emitted with `iso_ms` so stored text sorts as time; `weight_kg: float | None`). `SyncChanges` model with each table name as an optional list field, `extra="forbid"` (unknown table → 422). `SyncRequest(last_synced_at: str | None, changes: SyncChanges)`, `SyncResponse(server_time: str, changes: dict[str, list[dict]])`.
  - `apply_sync(conn: Connection, req: SyncRequest, server_time: str) -> dict[str, list[dict]]`.

- [ ] **Step 1: Write failing tests** — all B2 cases from `docs/backend-handoff.md`, plus:

```python
def test_first_sync_null_returns_all_rows(client): ...
def test_push_twice_is_idempotent(client): ...                 # row count stays 1
def test_older_updated_at_does_not_overwrite(client): ...
def test_pushed_rows_not_echoed(client): ...
def test_invalid_row_rejects_whole_batch(client): ...          # 422, and the valid row in the same batch is absent on next pull
def test_unknown_table_or_column_is_422(client): ...
def test_set_log_before_session_accepted(client): ...
def test_soft_deleted_row_returned(client): ...                # deleted_at set in pulled row
def test_weight_is_json_number(client): ...                    # pulled set_log weight_kg == 12.5 (float, not "12.5")
def test_timestamps_out_have_z(client): ...                    # server_time and every updated_at end with "Z"
def test_server_time_strictly_increases():                     # test_clock.py: frozen now → 3 calls give 3 increasing values;
    ...                                                        # now stepping back 1 s → next() still > previous
def test_clock_seeded_from_db(settings): ...                   # restart app: first server_time > max stored server_updated_at
```

- [ ] **Step 2: Run `uv run pytest tests/test_sync.py tests/test_clock.py -q`** → fail.

- [ ] **Step 3: Implement.** Route opens `engine.begin()` (BEGIN IMMEDIATE), calls `clock.next()` **inside** the transaction, upserts each row with `sqlite.insert(t).values(..., server_updated_at=server_time).on_conflict_do_update(index_elements=['id'], set_=..., where=excluded.updated_at > t.c.updated_at)`, then selects rows with `server_updated_at > last_synced_at AND server_updated_at != server_time` (all rows when null), converting booleans back to `true/false`. Pydantic validation failure → FastAPI 422 before the transaction; any DB error → rollback and `400 {"detail": "<table>: <reason>"}`, logged with `logger.exception`.

- [ ] **Step 4: Run `uv run pytest -q`** → all pass.

- [ ] **Step 5: Commit** `feat(backend): sync endpoint with last-writer-wins on SQLite`

---

### Task 3: Photo endpoints

**Files:** Create `backend/app/photos.py`, `backend/tests/test_photos.py`; Modify `backend/app/main.py`, `backend/app/sync.py`.

**Interfaces:**
- Produces: router with `PUT /api/exercises/{id}/photo` (raw `image/jpeg` body ≤ 2 MB → 204; larger → 413 `{"detail": "Photo is larger than 2 MB"}`; other content type → 415) and `GET /api/exercises/{id}/photo` (200 `image/jpeg` or 404 `{"detail": "No photo"}`). Files at `settings.photos_dir / f"{id}.jpg"`; `id` must parse as a UUID (else 422) so it can't escape the folder.
- `apply_sync` deletes the file when an accepted exercise row has `has_photo = false`.

- [ ] **Step 1: Failing tests:** `test_put_then_get_round_trips_bytes`, `test_get_unknown_is_404`, `test_has_photo_false_removes_file`, `test_too_large_is_413`, `test_non_uuid_id_is_422`.
- [ ] **Step 2: Run** `uv run pytest tests/test_photos.py -q` → fail.
- [ ] **Step 3: Implement** as above.
- [ ] **Step 4: Run** `uv run pytest -q` → pass.
- [ ] **Step 5: Commit** `feat(backend): exercise photo upload and download`

---

### Task 4: Daily snapshot

**Files:** Create `backend/app/snapshots.py`, `backend/tests/test_snapshots.py`; Modify `backend/app/main.py` (sync route).

**Interfaces:**
- Produces: `take_daily_snapshot(db_path: Path, backups_dir: Path, today: date, keep: int = 14) -> Path | None` — if `daily-rep-{today:%Y-%m-%d}.sqlite3` already exists return `None`; otherwise copy with `sqlite3.Connection.backup`, then delete the oldest `daily-rep-*.sqlite3` beyond `keep`. Called from the sync route **after** the transaction commits, with the local date of the PC; a snapshot failure is logged and never fails the sync.

- [ ] **Step 1: Failing tests:** `test_creates_snapshot_once_per_day` (second call same day returns None), `test_snapshot_is_a_readable_copy` (open it, row counts match), `test_keeps_newest_14` (pre-create 15 dated files → after call 14 remain and the oldest is gone), `test_snapshot_failure_does_not_fail_sync` (monkeypatch to raise → sync still 200).
- [ ] **Step 2: Run** → fail. **Step 3: Implement.** **Step 4: Run** `uv run pytest -q` → pass.
- [ ] **Step 5: Commit** `feat(backend): daily database snapshot, keep 14`

---

### Task 5: Auto-start scripts and docs

**Files:**
- Create: `backend/scripts/{install-autostart,start,stop,status}.ps1`
- Modify: `docs/hosting.md`, `docs/backend-handoff.md`, `backend/README.md`

**Interfaces:**
- `install-autostart.ps1` registers two Task Scheduler tasks, trigger **At log on** of the current user, running hidden: `DailyRep Backend` (`uv run uvicorn app.main:app --host 127.0.0.1 --port 8000`, working dir `backend/`) and `DailyRep Caddy` (`caddy run`, working dir `frontend/`). Re-running replaces them (`-Force`). `-Uninstall` switch removes both.
- `start.ps1` / `stop.ps1` start/end both tasks (`Start-ScheduledTask` / `Stop-ScheduledTask`); `status.ps1` prints each task's state and the result of `GET http://127.0.0.1:8000/api/health`.
- Every script uses `try/catch` with a readable message and exits non-zero on failure.

- [ ] **Step 1: Write the scripts.**
- [ ] **Step 2: Verify:** run `powershell -File backend/scripts/install-autostart.ps1`, then `status.ps1` → both tasks listed, health `{"status":"ok"}` (start them with `start.ps1` first). Then `stop.ps1` → health unreachable. Report the output.
- [ ] **Step 3: Docs.** `docs/hosting.md`: new section "Start automatically" (install, start/stop/status, where data, photos, backups and logs live, how to restore by copying a snapshot over `data/daily-rep.sqlite3` with the backend stopped). `docs/backend-handoff.md`: becomes Claude-owned contract — header says SQLite + this spec; stack line SQLite instead of PostgreSQL/psycopg; B1 types as implemented, keep the `[x]` on the health route and tick finished items; B2/B3 unchanged; **B4 replaced** by "Removed 2026-12-19: export happens on the phone (spec link)"; drop the Postgres-specific advice (`SET LOCAL`, `NUMERIC`, `DEFERRABLE`).
- [ ] **Step 4: Commit** `feat(backend): auto-start with Windows; docs for SQLite backend`

---

### Task 6: Reliable sync (foreground + backup notice)

**Files:**
- Create: `frontend/src/services/foregroundSync.ts` (+ `.test.ts`), `frontend/src/screens/today/BackupNotice.tsx` (+ `.test.tsx`)
- Modify: `frontend/src/main.tsx` (start foreground sync after boot), `frontend/src/screens/today/TodayScreen.tsx` (render notice under the header), `TodayScreen.css`

**Interfaces:**
- Consumes: `SyncService` (`src/services/sync/types.ts`), `Clock`, `meta.get('last_synced_at')`.
- Produces:
  - `startForegroundSync(deps: { sync: SyncService; clock: Clock; doc?: Document; minIntervalMs?: number }): () => void` — on `visibilitychange` to `visible`, calls `sync.syncNow()` if ≥ `minIntervalMs` (default `300_000`) since the last attempt and `!sync.isSyncing()`; errors are logged with `logger.error('foregroundSync', err)` and swallowed. Returns the unsubscribe.
  - `backupAgeDays(lastSyncedAt: string | null, now: number): number | null` — whole days since `lastSyncedAt`; `null` when ≤ 7 days. Never synced → `Infinity`.
  - `<BackupNotice />` — reads `last_synced_at`, re-reads on `sync.onStatus` `state === 'ok'`; text `Not backed up for {n} days. Open the app at home with the PC on.` or `Not backed up yet. Open the app at home with the PC on.` when never; renders nothing when not stale or when `sync` is null.

- [ ] **Step 1: Failing tests:** `syncs when the app becomes visible`, `does not sync again within 5 minutes`, `syncs again after 5 minutes`, `skips while a sync is running`, `logs and swallows sync errors`, `unsubscribe stops listening`; `backupAgeDays` cases: 7 days → null, 9 days → 9, null → Infinity; `BackupNotice`: shows 9-day text, hides after a status `ok` with a fresh `last_synced_at`, shows "Not backed up yet" when never.
- [ ] **Step 2: Run** `cd frontend; npx vitest run src/services/foregroundSync.test.ts src/screens/today/BackupNotice.test.tsx` → fail.
- [ ] **Step 3: Implement.** **Step 4: Run** `npx vitest run` and `npx tsc -b` → pass.
- [ ] **Step 5: Commit** `feat(sync): sync on return to the app; backup notice on Today`

---

### Task 7: Excel export

**Files:**
- Create: `frontend/src/services/export/{views,excel,share}.ts` (+ tests for `views` and `share`)
- Modify: `frontend/package.json` (`write-excel-file`), `frontend/src/screens/settings/SettingsScreen.tsx` (+ test)

**Interfaces:**
- Produces:
  - `buildExportViews(db: DailyRepDB): Promise<ExportViews>` with `ExportViews = { daily: DailyRow[]; habits: HabitDayRow[]; workouts: WorkoutRow[]; sets: SetRow[]; activities: ActivityRow[] }`. Columns exactly as the B4 views table (`v_daily` → Daily, `v_habit_days` → Habits, `v_sessions` → Workouts, `v_sets` → Sets, `v_activities` → Activities); Task 5 removes B4 from the doc, so read it with `git show c386c0a:docs/backend-handoff.md`. Plus `weight_kg` on `SetRow`. Live rows only; finished sessions only; local dates via `toLocalDate`; `routine` = routine name or `"Quick workout"`; `swapped` = set's exercise ≠ its routine item's exercise; `duration_minutes` = round((ended − started)/60 s − paused/60).
  - `buildWorkbook(views: ExportViews): Promise<Blob>` — `await import('write-excel-file')` (browser entry) inside the function; sheet names `Daily`, `Habits`, `Workouts`, `Sets`, `Activities`; header row bold; dates as text `YYYY-MM-DD`.
  - `shareFile(file: File, nav?: Pick<Navigator, 'share' | 'canShare'>): Promise<'shared' | 'downloaded' | 'cancelled'>` — `navigator.share({ files: [file] })` when `canShare({ files })`; `AbortError` → `'cancelled'`; otherwise anchor download.
  - Settings section **Export** with button **Export Excel** → `daily-rep-YYYY-MM-DD.xlsx`; failure shows `Export failed: <message>` (`role="alert"`) and logs.

- [ ] **Step 1: Failing tests** (`views.test.ts` with fixture rows): `excludes deleted rows and unfinished sessions`, `names quick workouts`, `marks swapped sets`, `subtracts paused time`, `dates a 21:30Z session on the next local day` (TZ pinned to Europe/Istanbul), `carries weight_kg on sets`, `includes archived habits`. `share.test.ts`: `shares when files are supported`, `downloads when not`, `returns cancelled on AbortError`. Settings: `Export Excel shares an xlsx file` (mock `buildWorkbook`/`shareFile` via module mock), `shows error when export fails`.
- [ ] **Step 2: Run** → fail.
- [ ] **Step 3:** confirm `write-excel-file` license is MIT in its `package.json`, then `npm i write-excel-file`; implement.
- [ ] **Step 4: Run** `npx vitest run`, `npx tsc -b`, `npm run build` → pass, and the build output shows `write-excel-file` in its own chunk.
- [ ] **Step 5: Commit** `feat(export): Excel export from the phone`

---

### Task 8: JSON for Claude

**Files:** Create `frontend/src/services/export/claudeJson.ts` (+ test); Modify `SettingsScreen.tsx` (+ test).

**Interfaces:**
- Produces:
  - `export const FORMAT = 'daily-rep/1'`.
  - `export const CLAUDE_INSTRUCTIONS: string` — tells the other chat: this is the owner's training data; reply with ONE JSON object `{"format":"daily-rep/1","routines":[{"name","exercises":[{"exercise","sets","reps"|"seconds","rest_seconds","superset","weight_kg"}]}]}`; exactly one of `reps`/`seconds`; supersets = adjacent items with the same letter label and the same `sets`; use exact existing exercise names; `weight_kg` optional (omit to keep current); ranges from Task 9.
  - `buildClaudeExport(db: DailyRepDB, now: Date, tz: string): Promise<ClaudeExport>` — shape exactly as in the spec ("JSON for Claude"); `history` = finished sessions with `started_at` within the last 56 days, oldest first; `superset` labels `"A"`, `"B"` … assigned per routine in position order; no ids; exercises sorted by name; routines by position.
  - Settings buttons **Copy for Claude** (`navigator.clipboard.writeText(JSON.stringify(doc, null, 2))` → status `Copied. Paste it into a Claude chat.`) and **Share JSON file** (`shareFile` from Task 7, `daily-rep-YYYY-MM-DD.json`). Clipboard rejection → `Couldn't copy. Use Share JSON file instead.` (`role="alert"`), logged.

- [ ] **Step 1: Failing tests:** `has format, tz, instructions`, `uses names not ids` (no key matching `/id$/` anywhere in the output), `labels supersets A, B per routine`, `limits history to 56 days`, `includes set weights`, `excludes deleted exercises and routines`; Settings: `copies JSON on Copy for Claude`, `shows fallback when clipboard fails`.
- [ ] **Step 2: Run** → fail. **Step 3: Implement.** **Step 4: Run** `npx vitest run` + `npx tsc -b` → pass.
- [ ] **Step 5: Commit** `feat(export): copy training data as JSON for Claude`

---

### Task 9: Import parsing and validation

**Files:** Create `frontend/src/services/import/parse.ts` (+ test).

**Interfaces:**
- Produces:
  - `ImportItem = { exercise: string; sets: number; reps: number | null; seconds: number | null; rest_seconds: number; superset: string | null; weight_kg: number | null }` (`weight_kg: null` = no change / none given).
  - `ImportRoutine = { name: string; items: ImportItem[] }`, `ImportDoc = { routines: ImportRoutine[] }`.
  - `parseImport(text: string): { ok: true; doc: ImportDoc; warnings: string[] } | { ok: false; errors: string[] }`.

Rules (each failure is one message; return at most the first 10):
- Extract from the first `{` to the last `}`; none, or `JSON.parse` fails → `That doesn't look like JSON from Claude. Paste the whole reply.`
- `format !== 'daily-rep/1'` → `Unknown format "<x>". Ask Claude to use format daily-rep/1.`
- `routines` missing/empty → `No routines found.`; routine name empty → `Routine <n>: name is missing`; no exercises → `Routine "<name>": has no exercises`.
- Item: `exercise` non-empty string; `sets` integer 1–20; exactly one of `reps` (integer 1–999) / `seconds` (integer 1–3600); `rest_seconds` integer 0–900, default 90 when missing; `superset` string or null/missing; `weight_kg` number 0–1000 or null/missing. Message shape: `Routine "Pull Day", exercise 2: sets must be a whole number from 1 to 20`.
- Supersets: same label must be adjacent, have ≥ 2 items, and equal `sets` → `Routine "<name>": superset "A" must be next to each other / needs at least 2 exercises / must have the same number of sets`.
- Same exercise name (case-insensitive) with two different non-null weights anywhere in the doc → `"Pull-up" has two different weights (20 and 22.5 kg)`.
- Unknown keys at any level → warning `Ignored unknown field "<key>" in Routine "<name>"`.

- [ ] **Step 1: Failing tests:** `parses a valid doc`, `extracts JSON from surrounding text and fences`, `rejects non-JSON`, `rejects wrong format`, `defaults rest to 90`, `requires exactly one of reps or seconds`, `checks ranges with readable messages`, `rejects broken supersets` (non-adjacent, single, unequal sets), `rejects conflicting weights`, `warns on unknown fields`, `caps errors at 10`.
- [ ] **Step 2: Run** → fail. **Step 3: Implement.** **Step 4: Run** → pass.
- [ ] **Step 5: Commit** `feat(import): parse and validate routines from Claude`

---

### Task 10: Import plan and save

**Files:** Create `frontend/src/services/import/plan.ts` (+ test); Modify `frontend/src/services/container.tsx` (add `importer` to `AppServices`).

**Interfaces:**
- Consumes: Task 9 `ImportDoc`; `newRow`, `touch` (`src/db/rows.ts`); `isLive`.
- Produces:
  - `ExerciseChoice = Record<string /* lowercased trimmed import name */, string | null /* existing exercise id, or null = create */>`.
  - `ImportPlan = { routines: { sourceName: string; savedName: string }[]; newExercises: { key: string; name: string; kind: 'reps' | 'time'; weight_kg: number | null }[]; weightChanges: { exerciseId: string; name: string; from: number | null; to: number }[]; errors: string[] }`.
  - `createImporter(db: DailyRepDB, clock: Clock)` returning `{ plan(doc: ImportDoc, choices: ExerciseChoice): Promise<ImportPlan>; apply(doc: ImportDoc, choices: ExerciseChoice): Promise<{ routineIds: string[] }> }`.
  - Matching: a name resolves to `choices[key]` if present, else to the live exercise whose trimmed lowercased name equals it, else it's new. New exercise `kind` = `time` if its items use `seconds`, else `reps`; if items disagree → error `"<name>" is used with both reps and seconds`.
  - Kind conflict with an existing exercise → error `"<name>" is a reps exercise but Claude gave seconds` (or the reverse).
  - Saved names: `<name> (<Mon D>)` using `clock()` local date (`Dec 19`); if that live routine name exists (or was already used earlier in this import) → `<name> (<Mon D>, 2)`, `, 3` ….
  - `apply`: re-runs `plan`; any `errors` → throws `ValidationError(errors[0])`. One Dexie `rw` transaction over `exercises`, `routines`, `routine_exercises`: create new exercises (`notes: ''`, `has_photo: false`); `touch` exercises in `weightChanges`; create routines with positions after the current max in doc order; items with `target_sets`, `target_reps`, `target_seconds`, `rest_seconds`, positions 0…n, and one `crypto.randomUUID()` `superset_group` per label per routine. All rows `_dirty: 1` (via `newRow`/`touch`).

- [ ] **Step 1: Failing tests:** `matches names ignoring case and spaces`, `lists unmatched names as new exercises`, `uses a chosen existing exercise for an unmatched name`, `lists weight changes and ignores null weights`, `errors on kind conflict`, `suffixes names already taken` (existing `Pull Day (Dec 19)` → `Pull Day (Dec 19, 2)`; two imported "Pull Day" → `, 2` for the second), `apply never modifies existing routines or items` (deep-equal before/after), `apply creates rows marked dirty with superset groups`, `apply writes nothing when plan has errors`.
- [ ] **Step 2: Run** → fail. **Step 3: Implement.** **Step 4: Run** `npx vitest run` + `npx tsc -b` → pass.
- [ ] **Step 5: Commit** `feat(import): plan and save imported routines as new`

---

### Task 11: Import screen

**Files:** Create `frontend/src/screens/import/ImportScreen.tsx`, `ImportScreen.css`, `ImportScreen.test.tsx`; Modify `frontend/src/App.tsx` (route `/import`), `SettingsScreen.tsx` (link **Import routines** in the Export section, renamed **Export & import**), `frontend/src/screens/routines/RoutinesScreen.tsx` (+ test: show `location.state.flash` once as `role="status"`).

**Interfaces:**
- Consumes: `parseImport` (Task 9), `services.importer` (Task 10).
- Behaviour: step 1 — `<textarea aria-label="Claude's reply">` + **Check**; parse errors listed (`role="alert"`). Step 2 — confirm screen as in the spec: per routine `"<source>" → saved as "<savedName>"`; **New exercises** each with a `<select aria-label="Match <name>">` whose first option is `Create new` and then every live exercise by name (changing it re-runs `plan`); **Weight changes** `<name> <from ?? 'none'> → <to> kg`; warnings in muted text; plan errors listed and **Import** disabled. **Cancel** returns to step 1 keeping the text. **Import** → `apply` → `navigate('/routines', { state: { flash: 'Imported N routine(s)' } })`; failure shows `Import failed: <message>` and logs.

- [ ] **Step 1: Failing tests:** `shows parse errors`, `shows saved name, new exercises and weight changes`, `choosing an existing exercise removes it from new exercises`, `import disabled when plan has errors`, `imports and navigates with flash`, `cancel keeps the pasted text`; Routines: `shows flash message once`.
- [ ] **Step 2: Run** → fail. **Step 3: Implement.** **Step 4: Run** `npx vitest run`, `npx tsc -b`, `npm run build` → pass.
- [ ] **Step 5: Commit** `feat(import): paste routines from Claude in Settings`

---

### Task 12: End-to-end check on the PC

- [ ] **Step 1:** `backend/scripts/start.ps1`; `status.ps1` → health ok.
- [ ] **Step 2:** From `frontend/`, `npm run build`; open `https://<pc-name>.local` on the PC browser with a fresh profile; add an exercise, finish a quick workout; Settings → **Sync now** → `Pushed N, pulled 0`.
- [ ] **Step 3:** Check `backend/data/daily-rep.sqlite3` has the rows (`uv run python -c "…select count(*) from set_logs…"`) and `backend/backups/` has today's snapshot.
- [ ] **Step 4:** In a second fresh browser profile open the app, **Sync now** → the workout appears (restore path).
- [ ] **Step 5:** Copy for Claude → paste into a scratch file and check it parses; paste it back into Import with a `routines` block → confirm screen → Import → routine appears with the date suffix.
- [ ] **Step 6:** Report results to the owner with the device checklist for the iPhone (sync, Excel share, Copy for Claude, Import). Update `docs/superpowers/specs/2026-12-19-backend-export-import-design.md` status line only if something changed.
