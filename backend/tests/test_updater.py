import subprocess
from pathlib import Path

import pytest

from app.updater import check, git, load_state, save_state


def _run(cwd: Path, *args: str) -> str:
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


def _identity(repo: Path) -> None:
    _run(repo, "config", "user.email", "test@example.com")
    _run(repo, "config", "user.name", "Test")


def _commit(repo: Path, files: dict[str, str], message: str) -> str:
    for name, content in files.items():
        path = repo / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content)
    _run(repo, "add", "-A")
    _run(repo, "commit", "-q", "-m", message)
    return _run(repo, "rev-parse", "HEAD")


class Repos:
    def __init__(self, tmp: Path):
        self.origin = tmp / "origin.git"
        self.work = tmp / "work"
        self._pusher = tmp / "pusher"
        subprocess.run(["git", "init", "-q", "--bare", "-b", "main", str(self.origin)], check=True)
        subprocess.run(["git", "clone", "-q", str(self.origin), str(self._pusher)], check=True, capture_output=True)
        _identity(self._pusher)
        _run(self._pusher, "checkout", "-q", "-b", "main")
        _commit(self._pusher, {"SETUP_VERSION": "1\n", "frontend/a.txt": "a", "backend/b.txt": "b"}, "first")
        _run(self._pusher, "push", "-q", "-u", "origin", "main")
        subprocess.run(["git", "clone", "-q", str(self.origin), str(self.work)], check=True, capture_output=True)
        _identity(self.work)

    def push_commit(self, files: dict[str, str]) -> str:
        sha = _commit(self._pusher, files, "upstream change")
        _run(self._pusher, "push", "-q", "origin", "main")
        return sha


@pytest.fixture
def repos(tmp_path):
    return Repos(tmp_path)


def test_up_to_date_when_no_new_commits(repos):
    assert check(repos.work, {}).decision == "up_to_date"


def test_update_when_upstream_ahead(repos):
    before = git(repos.work, "rev-parse", "HEAD")
    sha = repos.push_commit({"frontend/a.txt": "new"})
    result = check(repos.work, {})
    assert result.decision == "update"
    assert result.remote == sha
    assert git(repos.work, "rev-parse", "HEAD") == before


def test_dirty_tree_is_left_alone(repos):
    repos.push_commit({"frontend/a.txt": "new"})
    (repos.work / "frontend" / "a.txt").write_text("my edit")
    assert check(repos.work, {}).decision == "dirty"


def test_no_upstream_branch(repos):
    _run(repos.work, "checkout", "-q", "-b", "local-only")
    assert check(repos.work, {}).decision == "no_upstream"


def test_offline_when_fetch_fails(repos):
    _run(repos.work, "remote", "set-url", "origin", str(repos.origin.parent / "missing.git"))
    assert check(repos.work, {}).decision == "offline"


def test_needs_setup_when_setup_version_rises(repos):
    repos.push_commit({"SETUP_VERSION": "2\n"})
    assert check(repos.work, {}).decision == "needs_setup"


def test_skip_failed_sha(repos):
    sha = repos.push_commit({"frontend/a.txt": "broken"})
    assert check(repos.work, {"failed_sha": sha}).decision == "skip_failed"


def test_cannot_fast_forward_counts_as_dirty(repos):
    _commit(repos.work, {"backend/mine.txt": "local"}, "local commit")
    repos.push_commit({"frontend/a.txt": "new"})
    result = check(repos.work, {})
    assert result.decision == "dirty"
    assert "fast-forward" in result.reason


def test_state_round_trip_and_corrupt_file(tmp_path):
    path = tmp_path / "update-state.json"
    assert load_state(path) == {}
    save_state(path, {"result": "up_to_date", "failed_sha": None})
    assert load_state(path) == {"result": "up_to_date", "failed_sha": None}
    path.write_text("{not json")
    assert load_state(path) == {}


# ---- apply -------------------------------------------------------------------------------------------------------
import logging
import sqlite3

from app.config import Settings
from app.updater import StepFailed, apply


def _make_db(path: Path, revision: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(path) as c:
        c.execute("create table alembic_version (version_num text)")
        c.execute("insert into alembic_version values (?)", (revision,))
        c.execute("create table notes (body text)")
    c.close()


def _rows(path: Path) -> list[str]:
    with sqlite3.connect(path) as c:
        rows = [r[0] for r in c.execute("select body from notes")]
    c.close()
    return rows


def _revision(path: Path) -> str:
    with sqlite3.connect(path) as c:
        rev = c.execute("select version_num from alembic_version").fetchone()[0]
    c.close()
    return rev


class FakeSteps:
    def __init__(self, repo: Path, fail: str | None = None, healthy: bool = True, on_first_start=None):
        self.repo, self.fail, self._healthy, self.on_first_start = repo, fail, healthy, on_first_start
        self.calls: list[str] = []

    def _step(self, name: str) -> None:
        self.calls.append(name)
        if self.fail == name:
            raise StepFailed(name, "boom")

    def build(self, out_dir: Path) -> None:
        self._step("build")
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / "index.html").write_text(git(self.repo, "rev-parse", "HEAD"))

    def stop(self) -> None:
        self._step("stop")

    def sync_python(self) -> None:
        self._step("sync_python")

    def start(self) -> None:
        self._step("start")
        if self.on_first_start and self.calls.count("start") == 1:
            self.on_first_start()

    def healthy(self) -> bool:
        self.calls.append("healthy")
        return self._healthy


@pytest.fixture
def installed(repos, tmp_path):
    """A working install: the clone with a built dist and a database at its old revision."""
    settings = Settings(home=tmp_path / "home")
    _make_db(settings.db_path, "rev1")
    dist = repos.work / "frontend" / "dist"
    dist.mkdir(parents=True)
    (dist / "index.html").write_text("old site")
    return settings


LOG = logging.getLogger("test")


def test_apply_success_moves_head_and_swaps_dist(repos, installed):
    target = repos.push_commit({"frontend/a.txt": "new"})
    check(repos.work, {})
    steps = FakeSteps(repos.work)
    ok, message = apply(repos.work, installed, target, steps, LOG)
    assert ok, message
    assert git(repos.work, "rev-parse", "HEAD") == target
    front = repos.work / "frontend"
    assert (front / "dist" / "index.html").read_text() == target
    assert not (front / "dist-prev").exists() and not (front / "dist-next").exists()
    assert steps.calls == ["build", "stop", "sync_python", "start", "healthy"]
    assert list(installed.backups_dir.glob("before-update-*.sqlite3"))


def test_build_failure_keeps_old_site_and_head(repos, installed):
    old = git(repos.work, "rev-parse", "HEAD")
    target = repos.push_commit({"frontend/a.txt": "new"})
    check(repos.work, {})
    steps = FakeSteps(repos.work, fail="build")
    ok, message = apply(repos.work, installed, target, steps, LOG)
    assert not ok
    assert "build failed" in message
    assert git(repos.work, "rev-parse", "HEAD") == old
    assert (repos.work / "frontend" / "dist" / "index.html").read_text() == "old site"
    # Nothing was stopped, so nothing is restarted: the old site never went down.
    assert steps.calls == ["build"]


def test_unhealthy_rolls_back_code_and_dist(repos, installed):
    old = git(repos.work, "rev-parse", "HEAD")
    target = repos.push_commit({"frontend/a.txt": "new"})
    check(repos.work, {})
    steps = FakeSteps(repos.work, healthy=False)
    ok, message = apply(repos.work, installed, target, steps, LOG)
    assert not ok
    assert git(repos.work, "rev-parse", "HEAD") == old
    assert (repos.work / "frontend" / "dist" / "index.html").read_text() == "old site"
    assert steps.calls.count("start") == 2


def test_rollback_restores_db_when_revision_changed(repos, installed):
    def migrate():
        with sqlite3.connect(installed.db_path) as c:
            c.execute("update alembic_version set version_num = 'rev2'")
            c.execute("insert into notes values ('written by new version')")
        c.close()

    target = repos.push_commit({"frontend/a.txt": "new"})
    check(repos.work, {})
    ok, _ = apply(repos.work, installed, target, FakeSteps(repos.work, healthy=False, on_first_start=migrate), LOG)
    assert not ok
    assert _revision(installed.db_path) == "rev1"
    assert _rows(installed.db_path) == []


def test_rollback_keeps_syncs_made_during_the_build(repos, installed):
    def add(note: str, migrate: bool = False):
        with sqlite3.connect(installed.db_path) as c:
            c.execute("insert into notes values (?)", (note,))
            if migrate:
                c.execute("update alembic_version set version_num = 'rev2'")
        c.close()

    class SyncWhileBuilding(FakeSteps):
        def build(self, out_dir: Path) -> None:
            super().build(out_dir)
            add("synced during the build")

    target = repos.push_commit({"frontend/a.txt": "new"})
    check(repos.work, {})
    steps = SyncWhileBuilding(repos.work, healthy=False, on_first_start=lambda: add("new version", migrate=True))
    ok, _ = apply(repos.work, installed, target, steps, LOG)
    assert not ok
    assert _revision(installed.db_path) == "rev1"
    assert _rows(installed.db_path) == ["synced during the build"]


def test_rollback_keeps_db_when_revision_unchanged(repos, installed):
    def write():
        with sqlite3.connect(installed.db_path) as c:
            c.execute("insert into notes values ('synced meanwhile')")
        c.close()

    target = repos.push_commit({"frontend/a.txt": "new"})
    check(repos.work, {})
    ok, _ = apply(repos.work, installed, target, FakeSteps(repos.work, healthy=False, on_first_start=write), LOG)
    assert not ok
    assert _rows(installed.db_path) == ["synced meanwhile"]


# ---- run -----------------------------------------------------------------------------------------------------------
from datetime import datetime

from app.updater import run

NOW = lambda: datetime(2026, 12, 22, 4, 0, 0)  # noqa: E731


def _state(settings: Settings) -> dict:
    return load_state(settings.home / "update-state.json")


def test_run_records_success_and_clears_failed_sha(repos, installed):
    save_state(installed.home / "update-state.json", {"failed_sha": "0" * 40})
    target = repos.push_commit({"frontend/a.txt": "new"})
    assert run(repos.work, installed, FakeSteps(repos.work), NOW) == 0
    state = _state(installed)
    assert state["result"] == "updated"
    assert state["sha"] == target
    assert state["failed_sha"] is None
    assert state["last_check"] == "2026-12-22T04:00:00"


def test_run_records_failure_sets_failed_sha_exit_1(repos, installed):
    target = repos.push_commit({"frontend/a.txt": "new"})
    assert run(repos.work, installed, FakeSteps(repos.work, fail="build"), NOW) == 1
    state = _state(installed)
    assert state["result"] == "failed"
    assert state["failed_sha"] == target
    assert "build failed" in state["message"]


def test_failed_sha_is_not_retried(repos, installed):
    repos.push_commit({"frontend/a.txt": "broken"})
    run(repos.work, installed, FakeSteps(repos.work, fail="build"), NOW)
    second = FakeSteps(repos.work)
    assert run(repos.work, installed, second, NOW) == 0
    assert second.calls == []
    assert _state(installed)["result"] == "skip_failed"
    repos.push_commit({"frontend/a.txt": "fixed"})
    third = FakeSteps(repos.work)
    assert run(repos.work, installed, third, NOW) == 0
    assert "build" in third.calls


def test_run_needs_setup_message(repos, installed):
    before = git(repos.work, "rev-parse", "HEAD")
    repos.push_commit({"SETUP_VERSION": "2\n"})
    assert run(repos.work, installed, FakeSteps(repos.work), NOW) == 0
    state = _state(installed)
    assert state["result"] == "needs_setup"
    assert state["message"] == "A new version needs setup: double-click setup.cmd."
    assert git(repos.work, "rev-parse", "HEAD") == before


# ---- final review fixes --------------------------------------------------------------------------------------------
def test_merge_failure_is_recorded_as_failed(repos, installed):
    # An untracked file where the new version adds a tracked one makes the fast-forward refuse.
    target = repos.push_commit({"frontend/new.txt": "tracked upstream"})
    (repos.work / "frontend" / "new.txt").write_text("my untracked file")
    steps = FakeSteps(repos.work)
    assert run(repos.work, installed, steps, NOW) == 1
    state = _state(installed)
    assert state["result"] == "failed"
    assert state["failed_sha"] == target
    assert steps.calls == []
    assert (repos.work / "frontend" / "dist" / "index.html").read_text() == "old site"


def test_rollback_skips_db_restore_when_stop_fails(repos, installed):
    def migrate():
        with sqlite3.connect(installed.db_path) as c:
            c.execute("update alembic_version set version_num = 'rev2'")
            c.execute("insert into notes values ('written by new version')")
        c.close()

    class StopFailsOnRollback(FakeSteps):
        def stop(self) -> None:
            self.calls.append("stop")
            if self.calls.count("stop") == 2:
                raise StepFailed("stop", "still running")

    target = repos.push_commit({"frontend/a.txt": "new"})
    check(repos.work, {})
    steps = StopFailsOnRollback(repos.work, healthy=False, on_first_start=migrate)
    ok, _ = apply(repos.work, installed, target, steps, LOG)
    assert not ok
    # The backend may still hold the database open: never copy over it then.
    assert _revision(installed.db_path) == "rev2"


def test_windows_steps_never_rewrite_lock_files(monkeypatch, tmp_path):
    import app.updater as updater

    calls: list[list[str]] = []

    class Done:
        returncode, stdout, stderr = 0, "", ""

    monkeypatch.setattr(updater.shutil, "which", lambda name: name)
    monkeypatch.setattr(updater.subprocess, "run", lambda args, **kw: calls.append(args) or Done())
    steps = updater.WindowsSteps(tmp_path)
    steps.build(tmp_path / "dist-next")
    steps.sync_python()
    # A rewritten package-lock.json or uv.lock would make the tree dirty and block every later update.
    assert calls[0][:2] == ["npm", "ci"]
    assert calls[-1][:2] == ["uv", "sync"] and "--locked" in calls[-1]


def test_entry_script_imports_main_without_running(tmp_path):
    import runpy

    ns = runpy.run_path(str(Path(__file__).resolve().parent.parent / "run_updater.py"), run_name="not_main")
    assert callable(ns["main"])
