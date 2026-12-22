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
