"""座位预约：先认领、后到座。

现实约束（很重要）：
    这套系统**没法物理阻止别人坐下**。预约锁定的是页面显示，
    不是椅子。所以规则设计成"自我失效"：

    - 10 分钟不到座 -> 自动释放，座位回到摄像头判定的状态
    - 摄像头看到有人了 -> 视为到座，预约结束，交还给物理状态
    - 被别人先坐了 -> 摄像头同样判为有人，预约自然作废

    不做"预约后再也抢不到"那种设计，那是假的，而且会激化矛盾。
"""

from __future__ import annotations

import json
import os
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path

# 一次预约的默认时长（秒）。演示时可用 SEAT_RESERVE_TTL=30 快速看效果
DEFAULT_TTL = float(os.environ.get("SEAT_RESERVE_TTL", 600))
# 一个人最多同时持有的预约数，防止有人把整层楼都点了
MAX_PER_OWNER = 2

ACTIVE = "active"
ARRIVED = "arrived"
EXPIRED = "expired"
CANCELLED = "cancelled"


@dataclass
class Reservation:
    seat_id: str
    owner: str
    name: str
    created: float
    expires: float
    status: str = ACTIVE

    def to_dict(self, now: float | None = None) -> dict:
        now = now if now is not None else time.time()
        return {
            "seat_id": self.seat_id,
            "owner": self.owner,
            "name": self.name,
            "created": self.created,
            "expires": self.expires,
            "left": max(0, int(self.expires - now)),
            "status": self.status,
        }


class ReservationStore:
    """线程安全的内存表，顺带落盘，重启不至于全丢。"""

    def __init__(self, path: Path | None = None, ttl: float = DEFAULT_TTL):
        self.path = path
        self.ttl = ttl
        self._lock = threading.RLock()
        self._by_seat: dict[str, Reservation] = {}
        self._load()

    # ---------- 持久化 ----------
    def _load(self) -> None:
        if not self.path or not self.path.exists():
            return
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return
        now = time.time()
        for item in data.get("reservations", []):
            try:
                r = Reservation(
                    seat_id=str(item["seat_id"]),
                    owner=str(item["owner"]),
                    name=str(item.get("name") or "同学"),
                    created=float(item["created"]),
                    expires=float(item["expires"]),
                )
            except (KeyError, TypeError, ValueError):
                continue
            if r.expires > now:
                self._by_seat[r.seat_id] = r

    def _save(self) -> None:
        if not self.path:
            return
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            payload = {
                "reservations": [
                    {
                        "seat_id": r.seat_id,
                        "owner": r.owner,
                        "name": r.name,
                        "created": r.created,
                        "expires": r.expires,
                    }
                    for r in self._by_seat.values()
                ]
            }
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
            tmp.replace(self.path)
        except OSError:
            pass

    # ---------- 查询 ----------
    def get(self, seat_id: str) -> Reservation | None:
        with self._lock:
            return self._by_seat.get(seat_id)

    def active(self) -> dict[str, Reservation]:
        with self._lock:
            return dict(self._by_seat)

    def count_by_owner(self, owner: str) -> int:
        with self._lock:
            return sum(1 for r in self._by_seat.values() if r.owner == owner)

    # ---------- 操作 ----------
    def reserve(self, seat_id: str, owner: str, name: str,
                now: float | None = None) -> tuple[bool, str]:
        now = now if now is not None else time.time()
        with self._lock:
            self._sweep_locked(now)
            if seat_id in self._by_seat:
                return False, "这个座位已经有人预约了"
            if self.count_by_owner(owner) >= MAX_PER_OWNER:
                return False, f"同时最多预约 {MAX_PER_OWNER} 个座位"
            self._by_seat[seat_id] = Reservation(
                seat_id=seat_id,
                owner=owner,
                name=(name or "同学").strip()[:12] or "同学",
                created=now,
                expires=now + self.ttl,
            )
            self._save()
            return True, "ok"

    def cancel(self, seat_id: str, owner: str) -> tuple[bool, str]:
        with self._lock:
            r = self._by_seat.get(seat_id)
            if r is None:
                return False, "这个座位没有预约"
            if r.owner != owner:
                return False, "这不是你的预约"
            del self._by_seat[seat_id]
            self._save()
            return True, "ok"

    def release(self, seat_id: str, status: str = ARRIVED) -> None:
        """到座 / 被占：静默收回，不报错。"""
        with self._lock:
            r = self._by_seat.pop(seat_id, None)
            if r is not None:
                r.status = status
                self._save()

    def _sweep_locked(self, now: float) -> list[Reservation]:
        dropped = []
        for seat_id, r in list(self._by_seat.items()):
            if r.expires <= now:
                r.status = EXPIRED
                dropped.append(r)
                del self._by_seat[seat_id]
        if dropped:
            self._save()
        return dropped

    def sweep(self, now: float | None = None) -> list[Reservation]:
        now = now if now is not None else time.time()
        with self._lock:
            return self._sweep_locked(now)

    def clear(self) -> None:
        with self._lock:
            self._by_seat.clear()
            self._save()


def decorate_snapshot(snap: dict, active: dict[str, Reservation], now: float) -> None:
    """把预约叠加到快照上，并修正统计口径。

    两条规则：
      1. 预约优先显示 —— 只要还有预约，这个座位就显示"已约"，
         不会因为摄像头判成"暂离"就被顶掉（这正是用户会踩的坑）。
      2. 五项统计加起来必须等于总座位数 —— 预约座位从它原本的物理分类里
         扣掉，再单独记到 reserved，否则会出现 8+1+4+3+0=16 的情况。
    """
    summary = snap.setdefault("summary", {})
    for seat in snap.get("seats", []):
        r = active.get(seat.get("id"))
        if r is None:
            continue
        seat["reservation"] = r.to_dict(now)
        st = seat.get("state")
        if st in summary:
            summary[st] = max(0, summary[st] - 1)
        # 物理状态不是"空"：说明有人/有东西和预约冲突了，要标出来
        if st != "free":
            seat["conflict"] = st
    summary["reserved"] = len(active)
