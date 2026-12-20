"""Pairing code: a random secret the phone must send with every data request.

WHY: the PC listens on the home Wi-Fi with no login, so without this anyone on the same network
could read or overwrite the whole database. One owner per PC, so one shared secret is enough.

Run as a script to show the code for pairing a phone: `uv run python -m app.pairing [--new]`.
"""
import hmac
import logging
import re
import secrets
import sys
from pathlib import Path

from fastapi import HTTPException, Request

log = logging.getLogger("dailyrep")

NOT_PAIRED = "This phone isn't paired with the PC. Enter the pairing code in Settings → Sync."
WRONG_CODE = "The pairing code is wrong. Run show-token.ps1 on the PC and enter it again in Settings → Sync."


def normalize(code: str) -> str:
    # The code is shown in groups (abcd-ef01-…) so it can be typed on a phone; dashes, spaces and case don't count.
    return re.sub(r"[^0-9a-f]", "", code.lower())


def _write(path: Path, token: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    # Write then rename, so the backend never reads a half-written code.
    tmp = path.with_suffix(".tmp")
    tmp.write_text(token + "\n", encoding="ascii")
    tmp.replace(path)


def new_token(path: Path) -> str:
    token = secrets.token_hex(16)  # 128 bits: can't be guessed, even with unlimited tries on the LAN
    _write(path, token)
    log.debug("new pairing code written to %s", path)
    return token


def ensure_token(path: Path) -> str:
    if path.exists():
        token = normalize(path.read_text(encoding="ascii"))
        if len(token) == 32:
            return token
        log.warning("pairing code in %s is malformed; making a new one", path)
    return new_token(path)


def make_dependency(path: Path):
    def require_token(request: Request) -> None:
        header = request.headers.get("authorization", "")
        if not header.lower().startswith("bearer "):
            raise HTTPException(status_code=401, detail=NOT_PAIRED)
        sent = normalize(header[7:])
        # Read per request so show-token.ps1 -New takes effect without restarting the backend.
        try:
            expected = normalize(path.read_text(encoding="ascii"))
        except OSError:
            log.exception("could not read pairing code at %s", path)
            raise HTTPException(status_code=503, detail="The PC can't read its pairing code; restart the backend.")
        # Constant-time compare, so response timing can't leak how many characters were right.
        if not hmac.compare_digest(sent.encode(), expected.encode()):
            log.warning("refused %s %s: wrong pairing code from %s",
                        request.method, request.url.path, request.client.host if request.client else "?")
            raise HTTPException(status_code=401, detail=WRONG_CODE)

    return require_token


def grouped(token: str) -> str:
    return "-".join(token[i:i + 4] for i in range(0, len(token), 4))


if __name__ == "__main__":
    from .config import get_settings

    target = get_settings().token_path
    try:
        code = new_token(target) if "--new" in sys.argv else ensure_token(target)
    except OSError as err:
        print(f"[ERROR] could not read or write the pairing code at {target}: {err}", file=sys.stderr)
        sys.exit(1)
    print(grouped(code))
