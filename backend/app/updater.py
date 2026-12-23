"""Keeps a PC install up to date: fetch, and when the upstream branch moved, pull, build and restart.

WHY stdlib only (plus app.config and app.snapshots, which are stdlib only too): the scheduled task runs
backend/run_updater.py with `uv run --no-project` from the repo root, so uv's own Python runs it and not
backend/.venv: this runs `uv sync`, and Windows locks a venv's python.exe while it is in use. (Started from the
backend folder, uv would pick backend/.venv even with --no-project.) Keep these modules free of third-party imports.
"""
import json
import logging
import shutil
import sqlite3
import subprocess
import sys
import time
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Literal, Protocol

from .config import BACKEND_DIR, Settings, get_settings
from .snapshots import take_named_snapshot

log = logging.getLogger("dailyrep.updater")

Decision = Literal["up_to_date", "update", "dirty", "no_upstream", "offline", "needs_setup", "skip_failed"]


@dataclass(frozen=True)
class Check:
    decision: Decision
    local: str
    remote: str | None
    reason: str


def git(repo: Path, *args: str) -> str:
    out = subprocess.run(["git", *args], cwd=repo, check=True, capture_output=True, text=True)
    return out.stdout.strip()


def _setup_version(repo: Path, ref: str) -> int:
    # A missing or unreadable SETUP_VERSION counts as 0, so adding the file later reads as a rise.
    try:
        return int(git(repo, "show", f"{ref}:SETUP_VERSION"))
    except (subprocess.CalledProcessError, ValueError):
        return 0


def check(repo: Path, state: dict) -> Check:
    """Decide whether an update is due. Fetches, but never changes the working tree."""
    local = git(repo, "rev-parse", "HEAD")
    try:
        git(repo, "rev-parse", "--abbrev-ref", "@{u}")
    except subprocess.CalledProcessError:
        return Check("no_upstream", local, None, "this branch has no upstream branch to follow")
    if git(repo, "status", "--porcelain", "--untracked-files=no"):
        return Check("dirty", local, None, "the code folder has local changes")
    try:
        git(repo, "fetch", "--quiet")
    except subprocess.CalledProcessError as e:
        return Check("offline", local, None, f"couldn't reach GitHub: {(e.stderr or '').strip()[:200]}")
    remote = git(repo, "rev-parse", "@{u}")
    if remote == local:
        return Check("up_to_date", local, remote, "already the newest version")
    try:
        git(repo, "merge-base", "--is-ancestor", "HEAD", "@{u}")
    except subprocess.CalledProcessError:
        return Check("dirty", local, remote, "local commits: can't fast-forward to the newest version")
    if state.get("failed_sha") == remote:
        return Check("skip_failed", local, remote, f"{remote[:12]} failed before; waiting for a newer version")
    if _setup_version(repo, "@{u}") > _setup_version(repo, "HEAD"):
        return Check("needs_setup", local, remote, "A new version needs setup: double-click setup.cmd.")
    return Check("update", local, remote, f"new version {remote[:12]}")


def load_state(path: Path) -> dict:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def save_state(path: Path, state: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, indent=2), encoding="utf-8")
    tmp.replace(path)


class StepFailed(Exception):
    def __init__(self, step: str, detail: str):
        super().__init__(f"{step} failed: {detail}")
        self.step, self.detail = step, detail


class Steps(Protocol):
    def build(self, out_dir: Path) -> None: ...
    def stop(self) -> None: ...
    def sync_python(self) -> None: ...
    def start(self) -> None: ...
    def healthy(self) -> bool: ...


def db_revision(db_path: Path) -> str | None:
    if not db_path.exists():
        return None
    try:
        with sqlite3.connect(db_path) as c:
            row = c.execute("SELECT version_num FROM alembic_version").fetchone()
        c.close()
    except sqlite3.Error:
        return None
    return row[0] if row else None


def _restore_db(snapshot: Path, db_path: Path) -> None:
    # Copy beside it first: a half-written copy (disk full) must never replace the live file.
    tmp = db_path.with_suffix(".restore.tmp")
    shutil.copyfile(snapshot, tmp)
    # Stale WAL/SHM files from the newer version would be replayed over the restored copy.
    for suffix in ("-wal", "-shm"):
        Path(f"{db_path}{suffix}").unlink(missing_ok=True)
    tmp.replace(db_path)


def apply(repo: Path, settings: Settings, target: str, steps: Steps, log: logging.Logger) -> tuple[bool, str]:
    """Move to `target`, build, restart; on any failure put code, site and database back as they were."""
    front = repo / "frontend"
    dist, dist_next, dist_prev = front / "dist", front / "dist-next", front / "dist-prev"
    old = git(repo, "rev-parse", "HEAD")
    snapshot = take_named_snapshot(settings.db_path, settings.backups_dir, old[:12]) if settings.db_path.exists() else None
    rev_before = db_revision(settings.db_path)
    try:
        git(repo, "merge", "--ff-only", "--quiet", target)
    except subprocess.CalledProcessError as e:
        # A refused fast-forward leaves the tree as it was, so there is nothing to roll back.
        detail = (e.stderr or "").strip().splitlines()[:2]
        log.error("couldn't move code to %s: %s", target[:12], " ".join(detail))
        return False, f"couldn't move to {target[:12]}: {' '.join(detail) or 'git merge refused'}"
    log.info("moved code %s -> %s", old[:12], target[:12])
    stopped = False
    try:
        shutil.rmtree(dist_next, ignore_errors=True)
        # Built beside the live site, which keeps serving until the swap below.
        steps.build(dist_next)
        stopped = True
        steps.stop()
        if snapshot is not None:
            # Again, now that nothing writes any more: the copy from before the build misses what phones synced since.
            try:
                snapshot = take_named_snapshot(settings.db_path, settings.backups_dir, old[:12])
            except sqlite3.Error as e:
                raise StepFailed("database copy", str(e)) from e
        steps.sync_python()
        shutil.rmtree(dist_prev, ignore_errors=True)
        if dist.exists():
            dist.rename(dist_prev)
        dist_next.rename(dist)
        steps.start()
        if not steps.healthy():
            raise StepFailed("health check", "the backend didn't answer /api/health")
    except (StepFailed, OSError, subprocess.CalledProcessError) as e:
        failure = str(e) if isinstance(e, StepFailed) else f"{type(e).__name__}: {e}"
        log.error("update to %s failed (%s); rolling back to %s", target[:12], failure, old[:12])
        _rollback(repo, settings, steps, log, old, snapshot, rev_before, stopped)
        return False, f"{failure}; rolled back to {old[:12]}"
    shutil.rmtree(dist_prev, ignore_errors=True)
    return True, f"updated to {target[:12]}"


def _rollback(repo: Path, settings: Settings, steps: Steps, log: logging.Logger, old: str,
              snapshot: Path | None, rev_before: str | None, stopped: bool) -> None:
    front = repo / "frontend"
    dist, dist_next, dist_prev = front / "dist", front / "dist-next", front / "dist-prev"
    actions = [
        ("reset code", lambda: git(repo, "reset", "--hard", "--quiet", old)),
        ("restore site", lambda: _restore_dist(dist, dist_next, dist_prev)),
    ]
    if stopped:
        # The old services kept running until the stop, so only then is there anything to undo past the code.
        actions = [("stop", steps.stop), *actions,
                   ("sync python", steps.sync_python),
                   ("restore database", lambda: _restore_db_if_migrated(settings, snapshot, rev_before, log)),
                   ("start", steps.start)]
    # Each step is attempted even if an earlier one fails: getting as close to the old install as possible
    # beats stopping halfway. The one exception: if stop failed, the backend may still have the database open,
    # so it is never copied over.
    stop_failed = False
    for name, action in actions:
        if name == "restore database" and stop_failed:
            log.error("database not restored because stop failed; the snapshot %s is kept",
                      snapshot.name if snapshot else "(none)")
            continue
        try:
            action()
        except Exception as e:  # noqa: BLE001 - logged, and the next rollback step still runs
            stop_failed = stop_failed or name == "stop"
            log.exception("rollback step '%s' failed: %s", name, e)


def _restore_dist(dist: Path, dist_next: Path, dist_prev: Path) -> None:
    shutil.rmtree(dist_next, ignore_errors=True)
    if dist_prev.exists():
        shutil.rmtree(dist, ignore_errors=True)
        dist_prev.rename(dist)


def _restore_db_if_migrated(settings: Settings, snapshot: Path | None, rev_before: str | None,
                            log: logging.Logger) -> None:
    # Only a migration makes the old code unable to read the database; otherwise keep anything synced meanwhile.
    if snapshot is None or db_revision(settings.db_path) == rev_before:
        return
    _restore_db(snapshot, settings.db_path)
    log.warning("database restored from %s", snapshot.name)


def run(repo: Path, settings: Settings, steps: Steps, now: Callable[[], datetime]) -> int:
    """One scheduled check: decide, maybe apply, record the outcome. Returns the process exit code."""
    state_path = settings.home / "update-state.json"
    state = load_state(state_path)
    result = check(repo, state)
    log.info("check: %s (%s)", result.decision, result.reason)
    state.update(last_check=now().isoformat(timespec="seconds"), result=result.decision,
                 sha=result.local, message=result.reason)
    code = 0
    if result.decision == "update" and result.remote:
        ok, message = apply(repo, settings, result.remote, steps, log)
        state.update(result="updated" if ok else "failed", message=message,
                     sha=result.remote if ok else result.local)
        # Remember a broken version so the next runs don't rebuild it every day; a newer push clears this.
        state["failed_sha"] = None if ok else result.remote
        code = 0 if ok else 1
    state.setdefault("failed_sha", None)
    save_state(state_path, state)
    return code


class WindowsSteps:
    """The real build, stop/start and health check of a Windows install."""

    def __init__(self, repo: Path):
        self.repo = repo
        self.scripts = repo / "backend" / "scripts"

    def _run(self, step: str, args: list[str], cwd: Path) -> None:
        try:
            out = subprocess.run(args, cwd=cwd, capture_output=True, text=True, encoding="utf-8", errors="replace")
        except OSError as e:
            raise StepFailed(step, f"couldn't run {args[0]}: {e}") from e
        if out.returncode != 0:
            tail = "\n".join((out.stdout + out.stderr).strip().splitlines()[-5:])
            raise StepFailed(step, f"exit {out.returncode}: {tail}")

    @staticmethod
    def _exe(name: str) -> str:
        # npm is npm.cmd on Windows; subprocess only finds it through its full path.
        found = shutil.which(name)
        if not found:
            raise StepFailed(name, f"{name} isn't installed or isn't on PATH; run setup.cmd")
        return found

    def build(self, out_dir: Path) -> None:
        npm, front = self._exe("npm"), self.repo / "frontend"
        # ci, not install: install may rewrite the tracked package-lock.json, and a changed tree blocks updates.
        self._run("npm ci", [npm, "ci", "--no-audit", "--no-fund", "--loglevel=error"], front)
        # npm appends these to the last command of the script, which is `vite build`.
        self._run("build", [npm, "run", "build", "--", "--outDir", str(out_dir), "--emptyOutDir"], front)

    def _script(self, step: str, name: str) -> None:
        self._run(step, ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(self.scripts / name)],
                  self.repo)

    def stop(self) -> None:
        self._script("stop", "stop.ps1")

    def start(self) -> None:
        self._script("start", "start.ps1")

    def sync_python(self) -> None:
        # --locked: fail rather than rewrite uv.lock, for the same reason as npm ci.
        self._run("uv sync", [self._exe("uv"), "sync", "--locked", "--quiet"], self.repo / "backend")

    def healthy(self) -> bool:
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            try:
                with urllib.request.urlopen("http://127.0.0.1:8000/api/health", timeout=2) as r:
                    if json.load(r).get("status") == "ok":
                        return True
            except (OSError, ValueError):
                pass
            time.sleep(1)
        return False


def _setup_logging(settings: Settings) -> None:
    settings.logs_dir.mkdir(parents=True, exist_ok=True)
    handler = logging.FileHandler(settings.logs_dir / "update.log", encoding="utf-8")
    handler.setFormatter(logging.Formatter("[%(levelname)s] %(asctime)s updater: %(message)s", "%Y-%m-%dT%H:%M:%S"))
    log.addHandler(handler)
    log.setLevel(logging.INFO)


def main() -> int:
    settings = get_settings()
    _setup_logging(settings)
    repo = BACKEND_DIR.parent
    log.info("updater started with %s", sys.executable)
    try:
        return run(repo, settings, WindowsSteps(repo), datetime.now)
    except Exception:  # noqa: BLE001 - a scheduled task has no console: the log is the only place errors show
        log.exception("unexpected error during the update check")
        return 1


if __name__ == "__main__":
    sys.exit(main())
