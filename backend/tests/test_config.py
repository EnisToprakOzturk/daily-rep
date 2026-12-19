from pathlib import Path

from app.config import get_settings


def test_data_lives_outside_the_repo_by_default(monkeypatch, tmp_path):
    # WHY: a `git clean -fdx` or deleting the checkout must not take the database and its backups with it.
    monkeypatch.delenv("DAILYREP_HOME", raising=False)
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    assert get_settings().home == tmp_path / "daily-rep"


def test_dailyrep_home_overrides(monkeypatch, tmp_path):
    monkeypatch.setenv("DAILYREP_HOME", str(tmp_path / "x"))
    assert get_settings().home == Path(tmp_path / "x")
