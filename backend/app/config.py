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
    def logs_dir(self) -> Path:
        return self.home / "logs"


def get_settings() -> Settings:
    # WHY: tests and a future second install point DAILYREP_HOME elsewhere; the default keeps data next to the code.
    return Settings(home=Path(os.environ.get("DAILYREP_HOME", BACKEND_DIR)))
