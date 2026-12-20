import os
from dataclasses import dataclass
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent


@dataclass(frozen=True)
class Settings:
    home: Path

    @property
    def db_path(self) -> Path:
        return self.home / "data" / "daily-rep.sqlite3"

    @property
    def photos_dir(self) -> Path:
        return self.home / "photos"

    @property
    def backups_dir(self) -> Path:
        return self.home / "backups"

    @property
    def token_path(self) -> Path:
        return self.home / "token.txt"

    @property
    def logs_dir(self) -> Path:
        return self.home / "logs"


def get_settings() -> Settings:
    # WHY: data lives outside the git checkout, so cleaning or deleting the code can't take the database,
    # its backups and the photos with it. DAILYREP_HOME overrides (tests, a second install).
    if "DAILYREP_HOME" in os.environ:
        return Settings(home=Path(os.environ["DAILYREP_HOME"]))
    return Settings(home=Path(os.environ.get("LOCALAPPDATA", Path.home())) / "daily-rep")
