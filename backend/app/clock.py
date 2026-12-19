from datetime import datetime, timedelta
from typing import Callable

from .timefmt import iso_ms, parse_iso, utcnow

_STEP = timedelta(milliseconds=1)


class ServerClock:
    """Hands out strictly increasing server_time values.

    WHY: the client pulls rows with server_updated_at > its last server_time. Two syncs in the same
    millisecond, or a PC clock stepping back, would otherwise reuse a value and silently skip rows.
    """

    def __init__(self, now: Callable[[], datetime] = utcnow):
        self._now = now
        self._last: datetime | None = None

    def seed(self, last: str | None) -> None:
        if last is not None:
            floor = parse_iso(last)
            if self._last is None or floor > self._last:
                self._last = floor

    def next(self) -> str:
        now = self._now()
        # Truncate to whole milliseconds: stored text has ms precision, so comparisons must too.
        now = now.replace(microsecond=(now.microsecond // 1000) * 1000)
        if self._last is not None and now <= self._last:
            now = self._last + _STEP
        self._last = now
        return iso_ms(now)
