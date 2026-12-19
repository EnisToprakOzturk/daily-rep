from datetime import datetime, timezone


def iso_ms(dt: datetime) -> str:
    """UTC, millisecond precision, trailing Z: the one text form stored and sent, so text order equals time order."""
    if dt.tzinfo is None:
        raise ValueError("naive datetime: timestamps must carry a time zone")
    dt = dt.astimezone(timezone.utc)
    return dt.strftime("%Y-%m-%dT%H:%M:%S.") + f"{dt.microsecond // 1000:03d}Z"


def parse_iso(s: str) -> datetime:
    dt = datetime.fromisoformat(s.replace("Z", "+00:00") if s.endswith("Z") else s)
    if dt.tzinfo is None:
        raise ValueError(f"timestamp has no time zone: {s}")
    return dt


def utcnow() -> datetime:
    return datetime.now(timezone.utc)
