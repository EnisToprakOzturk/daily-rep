import logging
from datetime import date
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException

from .clock import ServerClock

from .config import Settings, get_settings
from .db import make_engine, run_migrations
from .logging_setup import configure_logging
from . import pairing, snapshots
from .photos import make_router
from .schemas import SyncRequest, SyncResponse
from .sync import SyncWriteError, apply_sync, latest_server_time

log = logging.getLogger("dailyrep")


def create_app(settings: Settings, clock: ServerClock | None = None) -> FastAPI:
    clock = clock or ServerClock()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        configure_logging(settings.logs_dir)
        # WHY: upgrading on every start means a schema change never needs a manual step on the PC.
        run_migrations(settings.db_path)
        pairing.ensure_token(settings.token_path)
        app.state.engine = make_engine(settings.db_path)
        with app.state.engine.connect() as conn:
            # Survives restarts: never issue a server_time below one already stored.
            clock.seed(latest_server_time(conn))
        log.debug("backend started, data in %s", settings.home)
        yield
        app.state.engine.dispose()

    app = FastAPI(title="daily-rep", lifespan=lifespan)
    app.state.settings = settings

    @app.get("/api/health")
    def health_check():
        return {"status": "ok"}

    # Everything but /api/health needs the pairing code; health stays open for status.ps1 and reveals nothing.
    paired = [Depends(pairing.make_dependency(settings.token_path))]
    app.include_router(make_router(settings.photos_dir), dependencies=paired)

    @app.post("/api/sync", response_model=SyncResponse, dependencies=paired)
    def post_sync(req: SyncRequest) -> SyncResponse:
        try:
            with app.state.engine.begin() as conn:
                # Taken inside the transaction (after BEGIN IMMEDIATE) so server_time order equals commit order.
                server_time = clock.next()
                changes = apply_sync(conn, req, server_time, settings.photos_dir)
        except SyncWriteError as err:
            log.exception("sync rejected, batch rolled back")
            raise HTTPException(status_code=400, detail=str(err)) from err
        try:
            # After commit, local PC date. A backup problem must never cost the phone its sync.
            snapshots.take_daily_snapshot(settings.db_path, settings.backups_dir, date.today())
        except Exception:
            log.exception("daily snapshot failed")
        log.debug("sync done at %s, pulled %d rows", server_time, sum(len(v) for v in changes.values()))
        return SyncResponse(server_time=server_time, changes=changes)

    return app


app = create_app(get_settings())
