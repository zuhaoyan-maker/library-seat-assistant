"""人工纠正：用户点"有人/没人"后，临时覆盖摄像头的判断。

为什么要设有效期：
    摄像头会出错，人也会出错。一次点击不应该永久改写座位状态，
    所以纠正只在 5 分钟内有效，之后自动交还给摄像头。
    同时所有点击仍然会被记录，用来分析"摄像头在哪些座位上最容易错"。
"""

from __future__ import annotations

import os
import threading
import time
from dataclasses import dataclass

# 纠正的生效时长（秒）
TTL = float(os.environ.get("SEAT_CORRECTION_TTL", 300))

# 用户说法 -> 座位状态
SAYS_TO_STATE = {"person": "occupied", "empty": "free"}
STATE_TO_SAYS = {"occupied": "person", "free": "empty"}


@dataclass
class Correction:
    seat_id: str
    state: str  # occupied | free
    owner: str
    created: float
    expires: float


class CorrectionStore:
    def __init__(self, ttl: float = TTL):
        self.ttl = ttl
        self._lock = threading.RLock()
        self._by_seat: dict[str, Correction] = {}

    def report(self, seat_id: str, state: str, owner: str,
               now: float | None = None) -> Correction:
        now = now if now is not None else time.time()
        with self._lock:
            self._sweep_locked(now)
            c = Correction(
                seat_id=seat_id,
                state=state,
                owner=owner,
                created=now,
                expires=now + self.ttl,
            )
            self._by_seat[seat_id] = c
            return c

    def get(self, seat_id: str) -> Correction | None:
        with self._lock:
            return self._by_seat.get(seat_id)

    def active(self) -> dict[str, Correction]:
        with self._lock:
            return dict(self._by_seat)

    def _sweep_locked(self, now: float) -> list[Correction]:
        dropped = []
        for seat_id, c in list(self._by_seat.items()):
            if c.expires <= now:
                dropped.append(c)
                del self._by_seat[seat_id]
        return dropped

    def sweep(self, now: float | None = None) -> list[Correction]:
        now = now if now is not None else time.time()
        with self._lock:
            return self._sweep_locked(now)

    def clear(self) -> None:
        with self._lock:
            self._by_seat.clear()


def apply_corrections(snap: dict, active: dict[str, Correction], now: float) -> None:
    """把人工纠正写进快照，并同步修正统计口径。

    必须在预约叠加之前调用：预约需要看到纠正后的状态才能判断冲突。
    """
    summary = snap.setdefault("summary", {})
    for seat in snap.get("seats", []):
        c = active.get(seat.get("id"))
        if c is None:
            continue
        old = seat.get("state")
        if c.state != old and old in summary and c.state in summary:
            summary[old] = max(0, summary[old] - 1)
            summary[c.state] = summary.get(c.state, 0) + 1
        seat["state"] = c.state
        seat["corrected"] = c.state
        seat["corrected_left"] = max(0, int(c.expires - now))
