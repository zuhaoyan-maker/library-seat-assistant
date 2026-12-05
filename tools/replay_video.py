#!/usr/bin/env python3
"""离线回放：把一段视频按"每 2 秒一帧"喂进状态机，打印完整时间线。

不用开服务器、不用等 4 分钟，几秒就能看到整段视频的判定结果。
调框、调阈值、改状态机逻辑时用它做 A/B 对比。

    python3 tools/replay_video.py ~/Movies/seat-demo/room.mp4
    python3 tools/replay_video.py room.mp4 --fast
    python3 tools/replay_video.py room.mp4 --every 2 --verbose
"""

from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

import cv2

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import config  # noqa: E402
from app.detectors import DiffSeatObserver  # noqa: E402
from app.seatmap import SeatMap  # noqa: E402
from app.state_machine import FREE, OCCUPIED, UNKNOWN, RoomState  # noqa: E402


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("--seatmap", default="data/seatmap.json")
    ap.add_argument("--every", type=float, default=2.0, help="每几秒采样一次（默认 2）")
    ap.add_argument("--fast", action="store_true", help="用演示时序 4s/15s")
    ap.add_argument("--verbose", action="store_true", help="每行都打印")
    args = ap.parse_args()

    if args.fast:
        config.apply_fast_timing()

    seatmap = SeatMap.load(Path(args.seatmap))
    if seatmap is None:
        print(f"读不到座位图：{args.seatmap}")
        return 1

    cap = cv2.VideoCapture(str(Path(args.video).expanduser()))
    if not cap.isOpened():
        print(f"打不开视频：{args.video}")
        return 1
    fps = cap.get(cv2.CAP_PROP_FPS) or 25
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    duration = total / fps

    ok, ref = cap.read()
    if not ok:
        print("读不到第一帧")
        return 1
    observer = DiffSeatObserver(seatmap, ref)
    room = RoomState(seatmap)

    print(f"视频 {duration:.0f}s | {len(seatmap.seats)} 个座位 | "
          f"ON={config.ON_SEC}s OFF={config.OFF_SEC}s "
          f"人={config.PERSON_RATIO} 物={config.BELONGING_RATIO} 记忆={config.AWAY_MEMORY_SEC}s")
    print("-" * 78)

    step = max(1, int(fps * args.every))
    last_line = ""
    i = 0
    while i < total:
        cap.set(cv2.CAP_PROP_POS_FRAMES, i)
        ok, frame = cap.read()
        if not ok:
            break
        obs = observer.observe(frame)
        room.apply(obs, i / fps)
        snap = room.snapshot()
        s = snap["summary"]
        line = f"t={i/fps:6.1f}s  空{s['free']:2d} 占{s['occupied']:2d} 离{s['away']:2d} 未{s['unknown']:2d}"
        if args.verbose or line[8:] != last_line:
            away = [x["id"] for x in snap["seats"] if x["state"] == "away"]
            occ = [x["id"] for x in snap["seats"] if x["state"] == "occupied"]
            extra = ""
            if occ:
                extra += "  占用:" + ",".join(occ)
            if away:
                extra += "  暂离:" + ",".join(away)
            print(line + extra)
            last_line = line[8:]
        i += step

    cap.release()
    final = room.snapshot()
    print("-" * 78)
    print("最终状态：")
    for st in (FREE, OCCUPIED, "away", UNKNOWN):
        ids = [x["id"] for x in final["seats"] if x["state"] == st]
        if ids:
            print(f"  {st:9s} {len(ids):2d} 个: {','.join(ids)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
