import sqlite3
from datetime import date

from app import snapshots
from app.snapshots import take_daily_snapshot
from tests.test_sync import exercise, sync

# Not today: the sync route itself snapshots today's date.
D = date(2030, 6, 1)


def test_creates_snapshot_once_per_day(settings, client):
    first = take_daily_snapshot(settings.db_path, settings.backups_dir, D)
    assert first == settings.backups_dir / "daily-rep-2030-06-01.sqlite3"
    assert first.exists()
    assert take_daily_snapshot(settings.db_path, settings.backups_dir, D) is None


def test_snapshot_is_a_readable_copy(settings, client):
    sync(client, {"exercises": [exercise(), exercise()]})
    path = take_daily_snapshot(settings.db_path, settings.backups_dir, D)
    with sqlite3.connect(path) as c:
        assert c.execute("select count(*) from exercises").fetchone()[0] == 2


def test_keeps_newest_14(settings, client):
    settings.backups_dir.mkdir(parents=True)
    for day in range(1, 16):
        (settings.backups_dir / f"daily-rep-2026-11-{day:02d}.sqlite3").write_bytes(b"old")
    take_daily_snapshot(settings.db_path, settings.backups_dir, D)
    names = sorted(p.name for p in settings.backups_dir.glob("daily-rep-*.sqlite3"))
    assert len(names) == 14
    assert names[-1] == "daily-rep-2030-06-01.sqlite3"
    assert "daily-rep-2026-11-02.sqlite3" not in names


def test_sync_takes_snapshot(settings, client):
    sync(client, {"exercises": [exercise()]})
    assert list(settings.backups_dir.glob("daily-rep-*.sqlite3"))


def test_snapshot_failure_does_not_fail_sync(client, monkeypatch):
    def boom(*a, **k):
        raise OSError("disk full")
    monkeypatch.setattr(snapshots, "take_daily_snapshot", boom)
    sync(client, {"exercises": [exercise()]})


def test_named_snapshot_keeps_three_and_ignores_daily(settings, client):
    import os
    import time

    from app.snapshots import take_named_snapshot

    settings.backups_dir.mkdir(parents=True, exist_ok=True)
    daily = settings.backups_dir / "daily-rep-2026-11-01.sqlite3"
    daily.write_bytes(b"daily")
    base = time.time() - 100
    for i, name in enumerate(["aaa", "bbb", "ccc"]):
        p = settings.backups_dir / f"before-update-{name}.sqlite3"
        p.write_bytes(b"old")
        os.utime(p, (base + i, base + i))
    path = take_named_snapshot(settings.db_path, settings.backups_dir, "ddd")
    assert path == settings.backups_dir / "before-update-ddd.sqlite3"
    with sqlite3.connect(path) as c:
        assert c.execute("select count(*) from exercises").fetchone()[0] == 0
    names = sorted(p.name for p in settings.backups_dir.glob("before-update-*.sqlite3"))
    assert names == ["before-update-bbb.sqlite3", "before-update-ccc.sqlite3", "before-update-ddd.sqlite3"]
    assert daily.exists()
