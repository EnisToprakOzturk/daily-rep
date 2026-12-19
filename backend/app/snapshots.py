import logging
import sqlite3
from datetime import date
from pathlib import Path

log = logging.getLogger("dailyrep")


def take_daily_snapshot(db_path: Path, backups_dir: Path, today: date, keep: int = 14) -> Path | None:
    """Copy the live database once per day, keeping the newest `keep` copies.

    WHY: the live file is a single copy; a bad write or a corrupted file would otherwise take all history with it.
    """
    target = backups_dir / f"daily-rep-{today:%Y-%m-%d}.sqlite3"
    if target.exists():
        return None
    backups_dir.mkdir(parents=True, exist_ok=True)
    tmp = target.with_suffix(".tmp")
    # The online backup API copies a consistent snapshot even while WAL has uncheckpointed pages.
    with sqlite3.connect(db_path) as src, sqlite3.connect(tmp) as dst:
        src.backup(dst)
    # sqlite3's "with" only commits; Windows refuses the rename while a handle is open.
    src.close()
    dst.close()
    tmp.replace(target)
    log.info("daily snapshot written: %s", target.name)

    # Names embed ISO dates, so name order is date order.
    old = sorted(backups_dir.glob("daily-rep-*.sqlite3"))[:-keep]
    for path in old:
        path.unlink()
        log.debug("removed old snapshot %s", path.name)
    return target
