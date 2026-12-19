import logging
from logging.handlers import RotatingFileHandler
from pathlib import Path

FORMAT = "[%(levelname)s] %(asctime)s %(funcName)s: %(message)s"


def configure_logging(logs_dir: Path) -> None:
    logs_dir.mkdir(parents=True, exist_ok=True)
    log = logging.getLogger("dailyrep")
    log.setLevel(logging.DEBUG)
    # Re-configuring (tests build many apps) must not stack duplicate handlers.
    for h in list(log.handlers):
        log.removeHandler(h)
        h.close()
    fmt = logging.Formatter(FORMAT)
    file_handler = RotatingFileHandler(logs_dir / "backend.log", maxBytes=1_000_000, backupCount=5, encoding="utf-8")
    console = logging.StreamHandler()
    for h in (file_handler, console):
        h.setFormatter(fmt)
        log.addHandler(h)
