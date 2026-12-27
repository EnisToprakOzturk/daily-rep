import logging
from pathlib import Path

from sqlalchemy import Connection, func, select
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.exc import IntegrityError

from .photos import delete_photo
from .schemas import SyncRequest
from .tables import TABLES

log = logging.getLogger("dailyrep")


class SyncWriteError(Exception):
    """A row passed validation but the database refused it (e.g. a unique constraint)."""

    def __init__(self, table: str, reason: str):
        super().__init__(f"{table}: {reason}")
        self.table = table


def apply_sync(conn: Connection, req: SyncRequest, server_time: str,
               photos_dir: Path | None = None) -> dict[str, list[dict]]:
    photos_to_delete: list[str] = []
    for name, table in TABLES.items():
        rows = getattr(req.changes, name) or []
        for row in rows:
            values = {**row.model_dump(), "server_updated_at": server_time}
            stmt = insert(table).values(**values)
            updates = {k: stmt.excluded[k] for k in values if k != "id"}
            if name == "routine_exercises":
                # A phone on the previous version doesn't send the weight; its edit must not erase the saved one.
                updates["weight_kg"] = func.coalesce(stmt.excluded.weight_kg, table.c.weight_kg)
            stmt = stmt.on_conflict_do_update(
                index_elements=[table.c.id],
                set_=updates,
                # Last writer wins by the client's updated_at; an older edit never overwrites a newer one.
                where=stmt.excluded.updated_at > table.c.updated_at,
            )
            try:
                written = conn.execute(stmt).rowcount
            except IntegrityError as err:
                raise SyncWriteError(name, str(err.orig)) from err
            # Only a row that actually won last-writer-wins may remove the photo.
            if name == "exercises" and written and values["has_photo"] is False:
                photos_to_delete.append(values["id"])
        if rows:
            log.debug("upserted %d %s", len(rows), name)

    if photos_dir is not None:
        for exercise_id in photos_to_delete:
            delete_photo(photos_dir, exercise_id)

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
