from datetime import datetime, timedelta, timezone

from app.clock import ServerClock

T0 = datetime(2026, 11, 11, 17, 0, 0, tzinfo=timezone.utc)


def test_server_time_strictly_increases_with_frozen_clock():
    clock = ServerClock(now=lambda: T0)
    a, b, c = clock.next(), clock.next(), clock.next()
    assert a < b < c
    assert a == "2026-11-11T17:00:00.000Z" and b == "2026-11-11T17:00:00.001Z"


def test_server_time_increases_when_clock_steps_back():
    times = iter([T0, T0 - timedelta(seconds=1)])
    clock = ServerClock(now=lambda: next(times))
    first = clock.next()
    assert clock.next() > first


def test_seed_sets_floor():
    clock = ServerClock(now=lambda: T0)
    clock.seed("2026-11-12T00:00:00.000Z")
    assert clock.next() == "2026-11-12T00:00:00.001Z"
