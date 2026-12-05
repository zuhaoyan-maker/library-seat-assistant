"""全局配置与运行期参数。"""

from __future__ import annotations

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("SEAT_DATA_DIR", ROOT / "data"))
WEB_DIR = ROOT / "web"

DATA_DIR.mkdir(parents=True, exist_ok=True)

SEATMAP_FILE = DATA_DIR / "seatmap.json"
HISTORY_FILE = DATA_DIR / "history.jsonl"
REFERENCE_FILE = DATA_DIR / "reference.jpg"

ROOM_NAME = os.environ.get("SEAT_ROOM_NAME", "自习室")

# ---- 状态机参数（秒）----
# 连续多久看到人 -> 判定占用
ON_SEC = float(os.environ.get("SEAT_ON_SEC", 15))
# 连续多久看不到人 -> 判定空位
OFF_SEC = float(os.environ.get("SEAT_OFF_SEC", 180))
# 多久没有新观测 -> 判定数据不可用
STALE_SEC = float(os.environ.get("SEAT_STALE_SEC", 45))
# 物品证据的有效窗口（秒）。
# 原来的 900 秒太长：有人路过蹭一下，2 分钟后判空时这条记忆还没过期，
# 那个座位就会被误判成"暂离"。真实的书包会一直留在画面里，
# 每帧都在刷新这个时间戳，所以缩短窗口不影响真正的占座。
AWAY_MEMORY_SEC = float(os.environ.get("SEAT_AWAY_MEMORY_SEC", 120))

# ---- 采集参数 ----
TICK_SEC = float(os.environ.get("SEAT_TICK_SEC", 2.0))
HISTORY_INTERVAL_SEC = 30.0

# ---- 无模型检测器的阈值（座位"核心区"内变化像素占比）----
# 画框越贴合椅面+桌前缘，这些值越稳定。现场用 /calibrate 的"实时判分"调。
PERSON_RATIO = float(os.environ.get("SEAT_PERSON_RATIO", 0.20))
BELONGING_RATIO = float(os.environ.get("SEAT_BELONGING_RATIO", 0.06))
DIFF_THRESHOLD = int(os.environ.get("SEAT_DIFF_THRESHOLD", 26))


# 是否在使用"演示时序"（短视频用）
FAST_TIMING = False


def apply_fast_timing() -> None:
    """缩短状态机时序。

    真实场景 15s/180s 是对的：人起身拿书、接水都不该立刻变空位。
    但一段 1 分钟的视频里根本凑不出 180 秒的"没人"，所以演示视频必须用短时序，
    否则座位永远是占用状态。
    """
    global ON_SEC, OFF_SEC, AWAY_MEMORY_SEC, FAST_TIMING
    ON_SEC = 4.0
    OFF_SEC = 15.0
    AWAY_MEMORY_SEC = 45.0
    FAST_TIMING = True
