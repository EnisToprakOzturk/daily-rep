import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI

from .config import Settings, get_settings
from .db import make_engine, run_migrations
from .logging_setup import configure_logging

log = logging.getLogger("dailyrep")


def create_app(settings: Settings) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        configure_logging(settings.logs_dir)
        # WHY: upgrading on every start means a schema change never needs a manual step on the PC.
        run_migrations(settings.db_path)
        app.state.engine = make_engine(settings.db_path)
        log.debug("backend started, data in %s", settings.home)
        yield
        app.state.engine.dispose()

    app = FastAPI(title="daily-rep", lifespan=lifespan)
    app.state.settings = settings

    @app.get("/api/health")
    def health_check():
        return {"status": "ok"}

    return app


app = create_app(get_settings())
