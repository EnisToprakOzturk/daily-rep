import logging

from sqlalchemy import Connection, func, select
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.exc import IntegrityError

from .schemas import SyncRequest
from .tables import TABLES

log = logging.getLogger("dailyrep")


class SyncWriteError(Exception):
    """A row passed validation but the database refused it (e.g. a unique constraint)."""

    def __init__(self, table: str, reason: str):
        super().__init__(f"{table}: {reason}")
        self.table = table


def apply_sync(conn: Connection, req: SyncRequest, server_time: str) -> dict[str, list[dict]]:
    for name, table in TABLES.items():
        rows = getattr(req.changes, name) or []
        for row in rows:
            values = {**row.model_dump(), "server_updated_at": server_time}
            stmt = insert(table).values(**values)
            stmt = stmt.on_conflict_do_update(
                index_elements=[table.c.id],
                set_={k: stmt.excluded[k] for k in values if k != "id"},
                # Last writer wins by the client's updated_at; an older edit never overwrites a newer one.
                where=stmt.excluded.updated_at > table.c.updated_at,
            )
            try:
                conn.execute(stmt)
            except IntegrityError as err:
                raise SyncWriteError(name, str(err.orig)) from err
        if rows:
            log.debug("upserted %d %s", len(rows), name)

    changes: dict[str, list[dict]] = {}
    for name, table in TABLES.items():
        cols = [c for c in table.c if c.name != "server_updated_at"]
        # Rows written by this request carry exactly server_time; excluding them avoids echoing the push back.
        q = select(*cols).where(table.c.server_updated_at != server_time).order_by(table.c.server_updated_at)
        if req.last_synced_at is not None:
            q = q.where(table.c.server_updated_at > req.last_synced_at)
        pulled = [dict(r._mapping) for r in conn.execute(q)]
        if pulled:
            changes[name] = pulled
    return changes


def latest_server_time(conn: Connection) -> str | None:
    values = [conn.execute(select(func.max(t.c.server_updated_at))).scalar() for t in TABLES.values()]
    present = [v for v in values if v is not None]
    return max(present) if present else None
