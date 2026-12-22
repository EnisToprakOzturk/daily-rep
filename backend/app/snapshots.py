import logging
import sqlite3
from datetime import date
from pathlib import Path

log = logging.getLogger("dailyrep")


def _copy_db(src_path: Path, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_suffix(".tmp")
    # The online backup API copies a consistent snapshot even while WAL has uncheckpointed pages.
    with sqlite3.connect(src_path) as src, sqlite3.connect(tmp) as dst:
        src.backup(dst)
    # sqlite3's "with" only commits; Windows refuses the rename while a handle is open.
    src.close()
    dst.close()
    tmp.replace(target)


def take_daily_snapshot(db_path: Path, backups_dir: Path, today: date, keep: int = 14) -> Path | None:
    """Copy the live database once per day, keeping the newest `keep` copies.

    WHY: the live file is a single copy; a bad write or a corrupted file would otherwise take all history with it.
    """
    target = backups_dir / f"daily-rep-{today:%Y-%m-%d}.sqlite3"
    if target.exists():
        return None
    _copy_db(db_path, target)
    log.info("daily snapshot written: %s", target.name)

    # Names embed ISO dates, so name order is date order.
    old = sorted(backups_dir.glob("daily-rep-*.sqlite3"))[:-keep]
    for path in old:
        path.unlink()
        log.debug("removed old snapshot %s", path.name)
    return target


def take_named_snapshot(db_path: Path, backups_dir: Path, name: str, keep: int = 3) -> Path:
    """Copy the live database before an update, keeping the newest `keep` before-update copies.

    WHY a separate name pattern: these must never push daily snapshots out of their 14-day window.
    """
    target = backups_dir / f"before-update-{name}.sqlite3"
    _copy_db(db_path, target)
    log.info("before-update snapshot written: %s", target.name)
    old = sorted(backups_dir.glob("before-update-*.sqlite3"), key=lambda p: p.stat().st_mtime)[:-keep]
    for path in old:
        path.unlink()
    return target
