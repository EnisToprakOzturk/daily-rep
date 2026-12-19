# daily-rep backend

FastAPI + SQLite. Keeps the second copy of the phone's data: the phone syncs to `POST /api/sync` whenever it reaches the PC.

- Contract: `docs/backend-handoff.md`. Design: `docs/superpowers/specs/2026-12-19-backend-export-import-design.md`.
- Running at home (auto-start, data folders, restoring a backup): `docs/hosting.md` section 7b.

```powershell
uv sync                 # install
uv run pytest           # tests
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000   # run by hand
```

Layout: `app/` (routes, sync, photos, snapshots), `migrations/` (Alembic, run automatically at startup), `tests/`, `scripts/` (Task Scheduler install, start, stop, status). Data (`data/`, `photos/`, `backups/`, `logs/`) lives in `%LOCALAPPDATA%\daily-rep`, outside the repo; set `DAILYREP_HOME` to move it.
