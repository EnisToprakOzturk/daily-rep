"""Keeps a PC install up to date: fetch, and when the upstream branch moved, pull, build and restart.

WHY stdlib only (plus app.config and app.snapshots, which are stdlib only too): the scheduled task runs this with
`uv run --no-project`, outside backend/.venv, because it runs `uv sync`, and Windows locks a venv's python.exe
while it is in use. Keep this module and those two free of third-party imports.
"""
import json
import logging
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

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
