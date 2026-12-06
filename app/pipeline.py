"""取流、主循环，以及把各部分串起来的 App。"""

from __future__ import annotations

import os
import threading
import time
from pathlib import Path

import cv2
import numpy as np

from . import config
from .corrections import SAYS_TO_STATE, CorrectionStore, apply_corrections
from .detectors import SeatObserver, build_observer
from .history import HistoryStore
from .reservations import ReservationStore, decorate_snapshot
from .seatmap import SeatMap
from .state_machine import FREE, OCCUPIED, RoomState


def probe_video(path: str) -> dict:
    """读视频时长/分辨率。失败返回空字典，不影响主流程。"""
    try:
        cap = cv2.VideoCapture(path)
    except Exception:
        return {}
    if not cap.isOpened():
        try:
            cap.release()
        except Exception:
            pass
        return {}
    fps = float(cap.get(cv2.CAP_PROP_FPS) or 0)
    frames = float(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
    h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
    try:
        cap.release()
    except Exception:
        pass
    return {
        "fps": fps,
        "frames": frames,
        "width": w,
        "height": h,
        "duration": (frames / fps) if fps > 0 else 0.0,
    }


def _is_url(s: str) -> bool:
    return s.lower().startswith(("rtsp://", "rtmp://", "http://", "https://"))


class FrameSource:
    """后台线程持续读帧，只保留最新一帧。

    推理比取流慢得多，所以"丢掉旧帧、只处理最新帧"是正确做法：
    不会越积越多，延迟也不会雪球式增长。

    三种来源统一处理：摄像头编号、RTSP 地址、本地视频文件。
    视频文件会按原速播放并循环——用来在买相机之前先用真实画面验证算法。
    """

    def __init__(self, source: int | str | None, width: int = 2560, height: int = 1440,
                 loop: bool = False):
        self.source = source
        self.width = width
        self.height = height
        self.loop = loop
        self.ended = False  # 视频播完了
        self.disabled = source is None
        self.is_file = (
            isinstance(source, str) and not _is_url(source) and Path(source).is_file()
        )
        self.fps = 15.0
        self.cap: cv2.VideoCapture | None = None
        self.status = "init"
        self._frame: np.ndarray | None = None
        self._ts = 0.0
        self._lock = threading.Lock()
        self._stop = False
        self._thread: threading.Thread | None = None
        self._last_read = 0.0

    def start(self) -> None:
        if self.disabled:
            self.status = "disabled"
            return
        self._thread = threading.Thread(target=self._run, daemon=True, name="capture")
        self._thread.start()

    def preopen(self) -> None:
        """必须在主线程调用一次。

        macOS 的摄像头授权申请要求主 run loop，在采集线程里打开会失败，
        严重时直接让进程段错误。这里先在主线程把设备打开，
        后台线程只是复用同一个句柄。
        """
        if self.disabled or self.is_file:
            return
        if not self._open():
            self.status = "offline"

    def _open(self) -> bool:
        try:
            cap = cv2.VideoCapture(self.source)
        except Exception:
            return False
        if not cap.isOpened():
            try:
                cap.release()
            except Exception:
                pass
            return False

        if self.is_file:
            fps = cap.get(cv2.CAP_PROP_FPS) or 15.0
            self.fps = max(1.0, min(60.0, float(fps)))
            self.cap = cap
            w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
            h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
            print(
                f"[video] 载入 {Path(str(self.source)).name}  {w}x{h}  {self.fps:.0f}fps"
                + ("  循环播放" if self.loop else "  播放一遍后定格")
            )
            return True

        # 先要 MJPG：USB 2.0 带宽下，2K 分辨率只有 MJPEG 才跑得动，
        # 否则摄像头会静默降到 720p，而你不会收到任何提示。
        try:
            cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*"MJPG"))
        except Exception:
            pass
        try:
            cap.set(cv2.CAP_PROP_FRAME_WIDTH, self.width)
            cap.set(cv2.CAP_PROP_FRAME_HEIGHT, self.height)
        except Exception:
            pass
        cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)

        ok, probe = cap.read()
        if ok and probe is not None:
            self.height, self.width = probe.shape[:2]
            with self._lock:
                self._frame = probe
                self._ts = time.time()
        print(f"[camera] 已连接 {self.source} -> {self.width}x{self.height}")

        self.cap = cap
        return True

    def _release(self) -> None:
        cap = self.cap
        self.cap = None
        if cap is not None:
            try:
                cap.release()
            except Exception:
                pass

    def stop(self) -> None:
        """停止采集。

        关键：绝对不能在这个方法里直接 release()。
        采集线程可能正卡在 cap.read() 里（AVFoundation 的 grabImageUntilDate），
        从别的线程释放底层委托对象会造成 use-after-free，macOS 上直接段错误。
        正确做法是置停止标志、等线程退出，由线程自己在 finally 里释放。
        """
        self._stop = True
        t = self._thread
        if t is not None and t.is_alive() and t is not threading.current_thread():
            t.join(timeout=5.0)
            if t.is_alive():
                print(f"[camera] 警告：采集线程未在 5 秒内退出，交由它自行释放")
                return
        self._release()

    def _run(self) -> None:
        try:
            self._loop()
        finally:
            self._release()

    def _loop(self) -> None:
        while not self._stop:
            if self.cap is None:
                if not self._open():
                    with self._lock:
                        self.status = "offline"
                    time.sleep(3.0)
                    continue

            cap = self.cap
            if cap is None:
                continue

            try:
                ok, frame = cap.read()
            except Exception:
                ok, frame = False, None

            # 视频播完：停在最后一帧，不再循环。画面留着，分析结果定格。
            if (not ok or frame is None) and self.is_file and not self.loop:
                with self._lock:
                    self.status = "ended"
                self.ended = True
                time.sleep(0.5)
                continue

            if (not ok or frame is None) and self.is_file and self.loop:
                try:
                    cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                    ok, frame = cap.read()
                except Exception:
                    ok, frame = False, None

            if not ok or frame is None:
                with self._lock:
                    self.status = "offline"
                if not self.is_file:
                    self._release()
                time.sleep(1.0)
                continue

            # 4K 视频降到 1080p 再处理：座位框是归一化坐标，缩放不影响判定，
            # 但解码和差分的开销能降一大截。
            if self.is_file and frame.shape[0] > 1080:
                scale = 1080.0 / frame.shape[0]
                frame = cv2.resize(frame, None, fx=scale, fy=scale,
                                   interpolation=cv2.INTER_AREA)

            with self._lock:
                self._frame = frame
                self._ts = time.time()
                self.status = "ok"

            if self.is_file:
                target = 1.0 / self.fps
                dt = time.time() - self._last_read
                if 0 < dt < target:
                    time.sleep(target - dt)
                self._last_read = time.time()

    def latest(self) -> tuple[float, np.ndarray | None]:
        with self._lock:
            return self._ts, self._frame

    def is_live(self, max_age: float = 5.0) -> bool:
        with self._lock:
            return self._frame is not None and (time.time() - self._ts) < max_age


class App:
    """全局运行状态：座位图、状态机、观测器、历史、缓存。"""

    def __init__(
        self,
        seatmap: SeatMap,
        mode: str = "diff",
        source: int | str = 0,
        admin_token: str | None = None,
        autostart: bool = True,
    ):
        self.mode = mode
        self.admin_token = admin_token
        self.seatmap = seatmap
        self.room = RoomState(seatmap)

        # 摄像头默认挂起：打开网页后要用户选设备、点「开始」才真的启动。
        # 程序启动就抢摄像头会让人措手不及（会议中、刚插上就被占用）。
        self._pending_camera = (
            source if (not autostart and isinstance(source, int)) else None
        )
        self.source = FrameSource(
            None if self._pending_camera is not None else source
        )
        # 演示/视频数据单独存，别污染真实房间的历史和预测基线
        self.history = HistoryStore(path=self._history_path())
        self.corrections = CorrectionStore()
        self.reservations = ReservationStore(
            path=config.DATA_DIR / ("reservations_demo.json" if self.source.is_file
                                    else "reservations.json")
        )

        self.reference: np.ndarray | None = None
        self.observer: SeatObserver | None = None

        self._lock = threading.RLock()
        self._auto_reference = False
        self._snapshot: dict = self._blank_snapshot()
        self._advice_cache: tuple[float, dict] = (0.0, {})
        self._forecast_cache: tuple[float, dict] = (0.0, {})
        self.reports: list[dict] = []

        if mode != "mock" and self._pending_camera is not None:
            # 等用户点「开始」再打开摄像头，这里什么都不做
            self.observer = None
            self._auto_reference = False
        elif mode != "mock":
            # 视频源永远用"自己第一帧"当空镜。
            # 摄像头那张 reference.jpg 是另一个场景，拿它当基准会把整幅画面判成变化。
            if not self.source.is_file:
                ref_path = config.REFERENCE_FILE
                if ref_path.exists():
                    img = cv2.imread(str(ref_path))
                    if img is not None:
                        self.reference = img
            if self.source.is_file:
                self._auto_timing(str(source))
            self.source.preopen()  # 主线程触发摄像头授权，别放后台线程
            if self.source.status == "offline":
                # 首次打不开就关掉后台线程的授权申请：那个路径会从非主线程
                # 调 AVFoundation，在 macOS 上可能直接段错误。
                os.environ["OPENCV_AVFOUNDATION_SKIP_AUTH"] = "1"
                print("[camera] 摄像头没打开（没授权 / 被占用 / 没插）。")
                print("         要只用视频就加 --source none，接好摄像头后重启即可。")
            self.source.start()
            self.observer = build_observer(mode, seatmap, self.reference)
            # 视频文件：默认用第一帧当空镜（录制时应先给 10 秒空房间）
            self._auto_reference = (
                mode == "diff" and self.reference is None and self.source.is_file
            )
        else:
            self.observer = build_observer("mock", seatmap)

    def _auto_timing(self, path: str) -> dict:
        """短视频自动切演示时序。

        判定空位要求"连续 OFF_SEC 秒看不到人"。视频总长比这个还短的话，
        座位永远不会变回空位——这不是算法问题，是时长不够。
        """
        info = probe_video(path)
        dur = info.get("duration") or 0.0
        info["auto_fast"] = False
        if dur and not config.FAST_TIMING and dur < config.OFF_SEC * 3:
            config.apply_fast_timing()
            info["auto_fast"] = True
            print(f"[video] 时长只有 {dur:.0f} 秒，而默认要连续 {180:.0f} 秒没人才能判空。")
            print("[video] 这段视频永远等不到，已自动改用演示时序（4s/15s）。")
        return info

    # ---------- 状态 ----------
    def _history_path(self) -> Path:
        if self.source.is_file:
            return config.DATA_DIR / "history_demo.jsonl"
        return config.HISTORY_FILE

    def source_label(self) -> str:
        if self.mode == "mock":
            return "演示数据"
        if getattr(self, "_pending_camera", None) is not None:
            return f"摄像头 {self._pending_camera}（待启动）"
        if self.source.disabled:
            return "未接相机"
        s = self.source.source
        if isinstance(s, int):
            return f"摄像头 {s}"
        if self.source.is_file:
            return Path(str(s)).name
        return "网络视频流"

    def _blank_snapshot(self) -> dict:
        snap = self.room.snapshot()
        snap.update(
            {
                "mode": self.mode,
                "camera": "init",
                "observer": getattr(self.observer, "name", "-"),
                "has_reference": self.reference is not None,
                "source": self.source_label(),
            }
        )
        snap["summary"]["reserved"] = 0
        snap["fast"] = config.FAST_TIMING
        snap["ended"] = bool(getattr(self.source, "ended", False))
        drift = getattr(self.observer, "global_ratio", None)
        snap["scene_drift"] = round(float(drift), 3) if drift is not None else None
        return snap

    def camera_status(self) -> str:
        if self.mode == "mock":
            return "mock"
        if getattr(self, "_pending_camera", None) is not None:
            return "idle"
        if self.source.disabled:
            return "disabled"
        if getattr(self.source, "ended", False):
            return "ended"
        if self.source.status == "offline":
            return "offline"
        if self.observer is None:
            return "no_reference"
        if not self.source.is_live(8.0):
            return "stalled"
        return "ok"

    # ---------- 主循环 ----------
    def tick(self) -> None:
        now = time.time()

        # 视频源：第一帧到手后自动当空镜，省得用户还得掐时间点按钮
        if self._auto_reference and self.mode == "diff":
            if self.source.is_live():
                if self.capture_reference(persist=False):
                    self._auto_reference = False
                    print("[auto] 已用视频第一帧作为空镜参考")

        cam = self.camera_status()

        if cam == "ended":
            # 视频播完了：保持最后一帧的分析结果，不更新、也不退化成"未知"，
            # 否则演示一结束整页变灰，看不出刚才分析出了什么。
            pass
        elif self.mode == "mock":
            obs = self.observer.observe(None) if self.observer else {}
            self.room.apply(obs, now)
        elif self.observer is None or cam in ("offline", "stalled"):
            self.room.apply({}, now)  # 全部传 None -> 状态机超时后降级为 unknown
        else:
            _, frame = self.source.latest()
            obs = self.observer.observe(frame) if frame is not None else {}
            self.room.apply(obs, now)

        # 人工纠正 5 分钟后自动失效，交还摄像头
        self.corrections.sweep(now)

        # 预约的两条自动结束规则
        self.reservations.sweep(now)
        for seat_id in list(self.reservations.active()):
            rt = self.room.runtimes.get(seat_id)
            # 摄像头看到有人 -> 不管是不是本人，预约都结束，交还给物理状态
            if rt is not None and rt.state == OCCUPIED:
                self.reservations.release(seat_id)

        snap = self.room.snapshot()
        self._decorate(snap, now)
        snap.update(
            {
                "mode": self.mode,
                "camera": cam,
                "observer": getattr(self.observer, "name", "-"),
                "has_reference": self.reference is not None,
                "source": self.source_label(),
            }
        )
        self.history.add(snap, now)

        # 无论相机什么状态都要刷新快照：离线时座位会退化为 unknown，
        # 前端必须能看到"数据不可用"，而不是停留在几分钟前的"全空"。
        with self._lock:
            self._snapshot = snap

    # ---------- 对外查询 ----------
    def live(self) -> dict:
        with self._lock:
            snap = dict(self._snapshot)
        snap["advice"] = self.advice()
        return snap

    def advice(self) -> dict:
        now = time.time()
        ts, cached = self._advice_cache
        if now - ts < 8.0 and cached:
            return cached

        data = self.history.advice()
        cam = self.camera_status()
        if cam == "ended":
            # 播完了但结果还在，别写成"看不了"
            data = {
                "level": "unknown",
                "text": "视频已播完，下面是最后一帧的结果",
                "free": data.get("free"),
                "total": data.get("total"),
                "unknown": data.get("unknown", 0),
                "p_find": 0.0,
            }
        elif cam not in ("ok", "mock"):
            # 没有画面就没有结论。这条规则比任何预测都重要。
            reason = {
                "offline": "相机不在线",
                "stalled": "画面卡住了",
                "no_reference": "还没拍空镜，无法判断",
                "disabled": "没有接相机",
                "ended": "视频已播完",
            }.get(cam, "数据不可用")
            data = {
                "level": "unknown",
                "text": f"{reason}，暂时看不了座位情况",
                "free": data.get("free"),
                "total": data.get("total"),
                "unknown": data.get("unknown", 0),
                "p_find": 0.0,
            }

        reserved = len(self.reservations.active())
        data["reserved"] = reserved
        if reserved and data.get("level") in ("good", "ok"):
            # 空位数已经不含预约座位了，所以这里是"另有"而不是"其中"
            data["text"] = f"{data['text']}，另有 {reserved} 个已预约"

        self._advice_cache = (now, data)
        return data

    def forecast(self, hours: int = 3) -> dict:
        now = time.time()
        ts, cached = self._forecast_cache
        if now - ts < 30.0 and cached:
            return cached
        data = self.history.forecast(hours)
        data["points_now"] = self._now_point()
        self._forecast_cache = (now, data)
        return data

    def _decorate(self, snap: dict, now: float) -> None:
        # 顺序不能换：预约要看纠正后的状态，才能正确判断"冲突"
        apply_corrections(snap, self.corrections.active(), now)
        decorate_snapshot(snap, self.reservations.active(), now)
        snap["fast"] = config.FAST_TIMING
        snap["ended"] = bool(getattr(self.source, "ended", False))
        drift = getattr(self.observer, "global_ratio", None)
        snap["scene_drift"] = round(float(drift), 3) if drift is not None else None

    def _effective_state(self, seat_id: str) -> str:
        """有人工纠正时以纠正为准，否则用摄像头判定。"""
        c = self.corrections.get(seat_id)
        if c is not None:
            return c.state
        rt = self.room.runtimes.get(seat_id)
        return rt.state if rt else "unknown"

    def report(self, seat_id: str, owner: str, says: str) -> tuple[bool, str]:
        state = SAYS_TO_STATE.get(says)
        if state is None:
            return False, "says 必须是 person 或 empty"
        if seat_id not in self.room.runtimes:
            return False, "没有这个座位"
        self.corrections.report(seat_id, state, owner)
        self.reports.append(
            {"ts": time.time(), "seat_id": seat_id, "says": says, "owner": owner}
        )
        del self.reports[:-500]
        print(f"[correct] {seat_id} -> {state} ({owner[:8]})")
        return True, "ok"

    def reserve_seat(self, seat_id: str, owner: str, name: str) -> tuple[bool, str]:
        if not owner:
            return False, "缺少设备标识"
        if seat_id not in self.room.runtimes:
            return False, "没有这个座位"
        if self._effective_state(seat_id) != FREE:
            return False, "这个座位现在不是空闲状态"
        ok, msg = self.reservations.reserve(seat_id, owner, name)
        if ok:
            self._advice_cache = (0.0, {})
            print(f"[reserve] {seat_id} <- {name} ({owner[:8]})")
        return ok, msg

    def cancel_reservation(self, seat_id: str, owner: str) -> tuple[bool, str]:
        ok, msg = self.reservations.cancel(seat_id, owner)
        if ok:
            self._advice_cache = (0.0, {})
            print(f"[reserve] 取消 {seat_id} ({owner[:8]})")
        return ok, msg

    def _now_point(self) -> dict:
        rec = self.history.recent(5)
        if not rec:
            return {}
        last = rec[-1]
        return {"ts": last["ts"], "free": last["free"], "total": last["total"]}

    # ---------- 操作 ----------
    def switch_source(self, path: str) -> dict:
        """把数据源切换到一段本地视频（网页上传后调用）。返回视频信息。"""
        # 注意：stop() 必须在锁外等。采集线程置帧时要拿这把锁，
        # 持锁 join 会互相等到超时。
        old = self.source
        old.stop()
        with self._lock:
            new = FrameSource(path)
            self.source = new

            if self.mode == "mock":
                self.mode = "diff"
            self.room = RoomState(self.seatmap)
            self.history = HistoryStore(path=self._history_path())
            # 视频演示用自己的预约文件，别把真实房间的预约带进来
            self.corrections = CorrectionStore()
            self.reservations = ReservationStore(
                path=config.DATA_DIR / "reservations_demo.json"
            )
            self.reference = None
            self.observer = None
            self._auto_reference = True
            self._advice_cache = (0.0, {})
            self._forecast_cache = (0.0, {})
            try:
                config.REFERENCE_FILE.unlink(missing_ok=True)
            except OSError:
                pass
            self._snapshot = self._blank_snapshot()
            new.start()

            # 等第一帧、立刻建空镜 —— 否则页面上会闪 2 秒
            # "还没拍空镜 / 15 个座位全部未知"，录屏时很难看。
            deadline = time.time() + 2.5
            while time.time() < deadline and not new.is_live():
                time.sleep(0.05)
            if new.is_live() and self.capture_reference(persist=False):
                self._auto_reference = False

            # 立刻用第一帧跑一次判定，页面直接变绿，不用等下一个 tick
            _, fr = self.source.latest()
            if fr is not None and self.observer is not None:
                self.room.apply(self.observer.observe(fr), time.time())

            snap = self.room.snapshot()
            self._decorate(snap, time.time())
            snap.update(
                {
                    "mode": self.mode,
                    "camera": self.camera_status(),
                    "observer": getattr(self.observer, "name", "-"),
                    "has_reference": self.reference is not None,
                    "source": self.source_label(),
                }
            )
            self._snapshot = snap

            print(f"[source] 已切换到视频：{path}")
            info = self._auto_timing(path)
            return info

    def set_seatmap(self, seatmap: SeatMap) -> None:
        with self._lock:
            self.seatmap = seatmap
            self.room.replace_seatmap(seatmap)
            if self.observer is not None:
                self.observer.reframe(seatmap, self.reference)
            self._snapshot = self.room.snapshot()
            self._snapshot.update(
                {
                    "mode": self.mode,
                    "camera": self.camera_status(),
                    "observer": getattr(self.observer, "name", "-"),
                    "has_reference": self.reference is not None,
                    "source": self.source_label(),
                }
            )

    def replay_source(self) -> tuple[bool, str]:
        """把当前视频从头再播一遍（演示时用来重来）。"""
        if self.source.disabled:
            return False, "没有视频源"
        if not self.source.is_file:
            return False, "只有视频源可以重播"
        spec = str(self.source.source)
        self.switch_source(spec)
        # 重播 = 从零开始，连带清掉预约和人工纠错
        self.reservations.clear()
        self.corrections.clear()
        return True, "ok"

    def _refresh_snapshot(self) -> None:
        """把当前状态重新打包成快照，页面不用等下一个 tick。"""
        snap = self.room.snapshot()
        self._decorate(snap, time.time())
        snap.update(
            {
                "mode": self.mode,
                "camera": self.camera_status(),
                "observer": getattr(self.observer, "name", "-"),
                "has_reference": self.reference is not None,
                "source": self.source_label(),
            }
        )
        self._snapshot = snap

    def start_camera(self, index: int) -> tuple[bool, str]:
        """用户点了「开始」才打开摄像头。

        启动前 self._pending_camera 挂着编号，camera_status() 返回 idle；
        启动后清空，状态机、历史、预约全部重新开始。
        """
        try:
            index = int(index)
        except (TypeError, ValueError):
            return False, "摄像头编号不对"
        if index < 0:
            return False, "摄像头编号不对"

        old = self.source
        old.stop()          # 锁外 join，否则采集线程置帧会互等
        with self._lock:
            self._pending_camera = None
            new = FrameSource(index)
            self.source = new

            if self.mode == "mock":
                self.mode = "diff"
            self.room = RoomState(self.seatmap)
            self.history = HistoryStore(path=self._history_path())
            self.corrections = CorrectionStore()
            self.reservations = ReservationStore(path=config.DATA_DIR / "reservations.json")
            self._advice_cache = (0.0, {})
            self._forecast_cache = (0.0, {})
            self._auto_reference = False

            # 摄像头沿用之前标定好的空镜
            self.reference = None
            ref_path = config.REFERENCE_FILE
            if ref_path.exists():
                img = cv2.imread(str(ref_path))
                if img is not None:
                    self.reference = img
            self.observer = build_observer(self.mode, self.seatmap, self.reference)

            new.preopen()   # 主线程触发授权
            if new.status == "offline":
                # 别再让后台线程去申请授权：macOS 上会从非主线程调 AVFoundation
                os.environ["OPENCV_AVFOUNDATION_SKIP_AUTH"] = "1"
            new.start()
            self._refresh_snapshot()

            ok = new.status != "offline"
            print(f"[camera] 用户启动摄像头 {index} → {'ok' if ok else '打不开'}")
            return ok, "ok" if ok else "offline"

    def reconnect_camera(self) -> tuple[bool, str]:
        """重新打开摄像头，不用重启进程。

        最常见的两种失败：别的程序（腾讯会议/Zoom/微信视频）占着摄像头，
        或者 macOS 的授权弹窗当时没点。前者关掉对方即可，后者需要重新申请。
        """
        now = time.time()
        if now - getattr(self, "_last_reconnect", 0) < 3.0:
            return False, "太频繁了，等两秒再试"
        self._last_reconnect = now

        old = self.source
        if old.disabled:
            return False, "当前没有接摄像头（--source none）"
        if old.is_file:
            return False, "当前是视频源，不是摄像头"
        spec = old.source

        old.stop()
        # 允许重新弹出授权申请：上次失败时我们把这个变量设上了
        os.environ.pop("OPENCV_AVFOUNDATION_SKIP_AUTH", None)

        new = FrameSource(spec)
        new.preopen()
        self.source = new
        new.start()
        self._advice_cache = (0.0, {})
        status = self.camera_status()
        print(f"[camera] 重连 -> {status}")
        return status in ("ok", "stalled"), status

    def capture_reference(self, persist: bool = True) -> bool:
        """把当前帧存为"空镜"参考帧，并重建观测器。

        persist=True 会写到磁盘，下次启动直接复用；
        视频上传时用 persist=False，避免把视频的空镜留给真实的摄像头。
        """
        _, frame = self.source.latest()
        if frame is None:
            return False
        self.reference = frame.copy()
        if persist:
            try:
                config.REFERENCE_FILE.parent.mkdir(parents=True, exist_ok=True)
                cv2.imwrite(str(config.REFERENCE_FILE), frame)
            except Exception:
                pass
        if self.mode == "diff":
            self.observer = build_observer("diff", self.seatmap, self.reference)

        # 换了空镜，之前所有的判定都作废了。必须把座位重置成"未知"，
        # 让下一拍立刻按新基准重新判断 —— 否则会卡在旧的"占用"状态里，
        # 还要再干等 180 秒滞回，看起来就像坏了。
        with self._lock:
            self.room = RoomState(self.seatmap)
        print("[reference] 已重置所有座位状态，将按新空镜重新判定")
        return True

    def jpeg(self, which: str = "snapshot") -> bytes | None:
        if which == "reference":
            frame = self.reference
        else:
            _, frame = self.source.latest()
        if frame is None:
            return None
        ok, buf = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), 82])
        return buf.tobytes() if ok else None

    def debug_scores(self) -> dict:
        obs = getattr(self.observer, "last_scores", {}) or {}
        _, frame = self.source.latest()
        frame_info = (
            {"w": int(frame.shape[1]), "h": int(frame.shape[0])} if frame is not None else None
        )
        return {
            "mode": self.mode,
            "observer": getattr(self.observer, "name", "-"),
            "camera": self.camera_status(),
            "source": self.source_label(),
            "frame": frame_info,
            "scene_drift": (
                round(float(getattr(self.observer, "global_ratio", 0.0) or 0.0), 3)
                if self.mode == "diff"
                else None
            ),
            "thresholds": {
                "person": config.PERSON_RATIO,
                "belonging": config.BELONGING_RATIO,
                "diff": config.DIFF_THRESHOLD,
            },
            "scores": obs,
        }


class Pipeline(threading.Thread):
    def __init__(self, app: App):
        super().__init__(daemon=True, name="pipeline")
        self.app = app
        self._stop = False

    def run(self) -> None:
        while not self._stop:
            try:
                self.app.tick()
            except Exception as exc:  # 单帧失败不能拖垮整个服务
                print(f"[pipeline] tick error: {exc!r}")
            time.sleep(config.TICK_SEC)

    def stop(self) -> None:
        self._stop = True
