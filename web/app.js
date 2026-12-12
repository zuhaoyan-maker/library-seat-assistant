/* 座位地图前端：SSE 实时推送 + 空位趋势 + 纠错 */
(() => {
  const $ = (sel, root = document) => root.querySelector(sel);
  const S = {
    snap: null,
    layout: { cols: 5, aisle_after: 2 },
    nodes: new Map(),
    sel: null,
  };

  // ---------- 中英切换 ----------
  const I18N = {
    zh: {
      title: "现在有空位吗", room: "自习室", sub: "实时座位", replay: "重播",
      cam0: "摄像头 0", cam1: "摄像头 1", cam2: "摄像头 2", cam3: "摄像头 3",
      start: "启动", upload: "上传视频", connecting: "连接中…",
      statFree: "空闲", statRes: "预约", statOcc: "在用", statAway: "暂离", statUnk: "未知",
      seats: "座位", stFree: "空", stOcc: "占用", stAway: "暂离", stUnknown: "未知",
      forecast: "接下来几小时", loading: "加载中…", hour: "最近一小时",
      sparkNote: "每个点代表当时有多少个空位",
      privacyTitle: "关于隐私",
      privacyBody: "本系统只统计\"座位有没有人\"，画面在设备本地处理，不上传、不保存、不识别任何人脸。如在现场看到摄像头，它只对着桌面和椅面。",
      privacyTip: "发现不准？点任意座位帮我们纠错，这会直接改进识别。",
      sheetAsk: "这个座位现在实际情况是？", sheetPerson: "有人", sheetEmpty: "没人", sheetClose: "关闭",
      st_free: "空", st_reserved: "已约", st_occupied: "占用", st_away: "暂离", st_unknown: "未知",
      mode_diff: "差分模式", mode_yolo: "视觉模型", mode_mock: "演示数据",
      ago_now: "刚刚", ago_min: (n) => `${n} 分钟前`, ago_hour: (n) => `${n} 小时前`,
      subLive: (s) => `实时分析 · ${s}`, demoTag: " · 演示时序", endedTag: " · 已播完",
      advFree: (f, t2) => `当前 ${f}/${t2} 个空位`, advUnk: (n) => `${n} 个座位暂时看不到`,
      adv_plenty: "现在空位充足，可以直接来", adv_few: "还有位置，但不多",
      adv_full: "现在满座，建议稍后", adv_nodata: "还没有数据", adv_hidden: "暂时看不到座位情况",
      adv_later: (x) => `；${x} 后预计更空`,
      drift: (p) => `<strong>画面变化异常（${p}%）。</strong>摄像头可能被移动过，或光照整体变了——此刻所有座位的判断都不可信。请到 <a href="/calibrate">标定页</a> 重新点「拍空镜」。`,
      alIdle: "<strong>摄像头还没有启动。</strong>选好设备后点上面的「启动」——在你点之前，程序不会打开摄像头。",
      alOffline: "<strong>相机离线。</strong>请检查连接线，并确认没有别的程序占用摄像头（腾讯会议 / Zoom / 微信视频 / Photo Booth）。<br>",
      alEnded: "<strong>视频已播放完毕。</strong>分析结果停留在最后一帧，不再更新。重新上传可再分析一遍；接摄像头时才是持续实时分析。",
      alStalled: "<strong>画面卡住了。</strong>超过 8 秒没有新画面，下面的状态可能已经过时。",
      alDisabled: "<strong>没有接相机。</strong>可以在 <a href=\"/calibrate\">标定页</a> 上传一段录像，或者用 <code>--source 0</code> 接上摄像头。",
      alNoRef: "<strong>还没拍空镜。</strong>先打开 <a href=\"/calibrate\">标定页</a>：房间空着时点「拍空镜」；没有相机的话，也可以在那里上传一段录像。",
      btnReconnect: "重试连接摄像头", reconnecting: "正在连接…", reconnected: "摄像头已连上",
      stillBad: (x) => `还是不行：${x}`,
      camStarted: (i) => `摄像头 ${i} 已启动`, camFailed: (i) => `摄像头 ${i} 打不开，换一个编号试试`,
      startFailed: (m) => `启动失败：${m}`,
      metaSystem: (x) => `系统判断：${x}`, metaActual: (x) => `（实际：${x}）`, metaUpdated: (x) => ` · ${x}更新`,
      reserveMine: "你已预约", reserveOther: (n) => `${n} 已预约`, reserveAfter: " 后自动释放",
      conflictAway: "摄像头看到这个座位上有物品（暂离），可能被人先占了。",
      conflictOcc: "摄像头看到这个座位已经有人在坐，可能被人先占了。",
      cancelResv: "取消预约",
      reserveBtn: "预约这个座位（保留 10 分钟）",
      reserveHint: "预约只是先在页面上占个位，不会真的锁住椅子；到了没人坐，10 分钟后自动释放。",
      noReserveOcc: "这个座位有人，不能预约",
      noReserveAway: "这个座位东西还在（暂离），不能预约",
      noReserveUnk: "看不到这个座位的情况，暂时不能预约",
      correctedLine: (x) => `你看到的"${x}"来自人工核对，5 分钟后自动交还摄像头。`,
      streamEnded: "视频已播放完毕", started: "已启动",
      starting: "启动中…", unknownData: "无数据", manualCheck: "人工核对",
      sparkLive: (n) => `最近一小时空位变化，现在 ${n} 个`,
      fcEmpty: "数据还不够，先积累几天历史，才能预测",
      fcNow: "现在", fcFree: "空位", fcChance: (p) => `${p}% 有座`,
      promptName: "留个称呼，别人看到就知道是谁约的（可以留空）", defaultName: "同学",
      reserveFailed: "预约失败", cancelFailed: "取消失败", cancelOk: "已取消预约",
      reservedMin: (n) => `已为你保留 ${n} 分钟`, reservedSec: (n) => `已为你保留 ${n} 秒`,
      submitFailed: "提交失败", submitFailNet: "提交失败，检查网络",
      markedPerson: "已标记为有人，5 分钟内以此为准", markedEmpty: "已标记为空位，5 分钟内以此为准",
      replayed: "已从头重播", replayFailed: "重播失败", switched: "已切换到中文",
    },
    en: {
      title: "Is there a seat free now?", room: "Study room", sub: "Live seats", replay: "Replay",
      cam0: "Camera 0", cam1: "Camera 1", cam2: "Camera 2", cam3: "Camera 3",
      start: "Start", upload: "Upload video", connecting: "Connecting…",
      statFree: "Free", statRes: "Reserved", statOcc: "In use", statAway: "Away", statUnk: "Unknown",
      seats: "Seats", stFree: "Free", stOcc: "Occupied", stAway: "Away", stUnknown: "Unknown",
      forecast: "Next few hours", loading: "Loading…", hour: "Last hour",
      sparkNote: "Each point is the number of free seats at that moment",
      privacyTitle: "Privacy",
      privacyBody: "The system only counts whether a seat is taken. Frames are processed on this device: nothing is uploaded, stored, or used for face recognition. The camera only looks at desktops and chair surfaces.",
      privacyTip: "Something wrong? Tap any seat to correct it — that feedback improves detection.",
      sheetAsk: "What is the actual situation here?", sheetPerson: "Occupied", sheetEmpty: "Empty", sheetClose: "Close",
      st_free: "Free", st_reserved: "Reserved", st_occupied: "Occupied", st_away: "Away", st_unknown: "Unknown",
      mode_diff: "Diff mode", mode_yolo: "Vision model", mode_mock: "Demo data",
      ago_now: "just now", ago_min: (n) => `${n} min ago`, ago_hour: (n) => `${n} h ago`,
      subLive: (s) => `Live · ${s}`, demoTag: " · demo timing", endedTag: " · finished",
      advFree: (f, t2) => `${f} of ${t2} seats free`, advUnk: (n) => `${n} seats not visible`,
      adv_plenty: "Plenty of seats — you can come now", adv_few: "A few seats left",
      adv_full: "Full right now — try later", adv_nodata: "No data yet", adv_hidden: "Seat data unavailable",
      adv_later: (x) => `; expected to be emptier after ${x}`,
      drift: (p) => `<strong>Scene changed by ${p}%.</strong>The camera may have been moved, or the lighting changed — seat readings cannot be trusted right now. Please re-capture the reference frame on the <a href="/calibrate">calibration page</a>.`,
      alIdle: "<strong>The camera is not running yet.</strong> Pick a device above and press “Start” — nothing is opened until you do.",
      alOffline: "<strong>Camera offline.</strong> Check the cable, and make sure no other app is using the camera (Zoom / WeChat video call / Photo Booth).<br>",
      alEnded: "<strong>Video finished.</strong> The result is frozen at the last frame; upload again to re-run. Only a live camera gives continuous analysis.",
      alStalled: "<strong>Picture stalled.</strong> No new frame for over 8 seconds — the states below may be out of date.",
      alDisabled: "<strong>No camera connected.</strong> You can upload a clip on the <a href=\"/calibrate\">calibration page</a>, or restart with <code>--source 0</code>.",
      alNoRef: "<strong>No reference frame yet.</strong> Open the <a href=\"/calibrate\">calibration page</a> and capture an empty-room frame, or upload a clip there.",
      btnReconnect: "Reconnect camera", reconnecting: "Connecting…", reconnected: "Camera connected",
      stillBad: (x) => `Still failing: ${x}`,
      camStarted: (i) => `Camera ${i} started`, camFailed: (i) => `Cannot open camera ${i} — try another number`,
      startFailed: (m) => `Failed to start: ${m}`,
      metaSystem: (x) => `System says: ${x}`, metaActual: (x) => ` (actual: ${x})`, metaUpdated: (x) => ` · updated ${x}`,
      reserveMine: "Reserved by you", reserveOther: (n) => `Reserved by ${n}`, reserveAfter: " until it is released",
      conflictAway: "The camera sees belongings on this seat (the occupant stepped away); someone may have taken it.",
      conflictOcc: "The camera sees someone already sitting here; this seat may have been taken.",
      cancelResv: "Cancel reservation",
      reserveBtn: "Reserve this seat (hold 10 min)",
      reserveHint: "A reservation only marks the seat on this page; it does not lock the chair. If nobody arrives, it is released after 10 minutes.",
      noReserveOcc: "Someone is sitting here — cannot reserve",
      noReserveAway: "Belongings are still here (away) — cannot reserve",
      noReserveUnk: "This seat cannot be seen right now — cannot reserve",
      correctedLine: (x) => `The “${x}” you see is a manual correction; it returns to the camera after 5 minutes.`,
      streamEnded: "Video finished", started: "Started",
      starting: "Starting…", unknownData: "No data", manualCheck: "Manual",
      sparkLive: (n) => `Free seats over the last hour — now ${n}`,
      fcEmpty: "Not enough history yet to forecast",
      fcNow: "Now", fcFree: "free", fcChance: (p) => `${p}% chance`,
      promptName: "Your name (optional) — others will see who reserved", defaultName: "Student",
      reserveFailed: "Reservation failed", cancelFailed: "Could not cancel", cancelOk: "Reservation cancelled",
      reservedMin: (n) => `Held for you for ${n} min`, reservedSec: (n) => `Held for you for ${n} s`,
      submitFailed: "Submission failed", submitFailNet: "Submission failed — check your connection",
      markedPerson: "Marked as occupied; this overrides the camera for 5 minutes",
      markedEmpty: "Marked as empty; this overrides the camera for 5 minutes",
      replayed: "Replaying from the start", replayFailed: "Replay failed", switched: "Switched to English",
    },
  };
    const URL_LANG = new URLSearchParams(location.search).get("lang");
  if (URL_LANG === "en" || URL_LANG === "zh") localStorage.setItem("seat_lang", URL_LANG);
  let LANG = localStorage.getItem("seat_lang") === "en" ? "en" : "zh";
  function t(k, ...args) {
    const v = (I18N[LANG] || {})[k] ?? I18N.zh[k];
    if (v === undefined) return "";
    return typeof v === "function" ? v(...args) : v;
  }
  function stateText(k) { return t("st_" + k) || k; }
  const GROUP_EN = { "隔断位": "Cubicles", "A 桌": "Table A", "B 桌": "Table B" };
  const ROOM_EN = { "祥波书院D栋1楼自习室": "Harmonia College · Block D · Floor 1 Study Room" };
  function roomName(x) {
    if (LANG !== "en") return x || t("room");
    return ROOM_EN[x] || t("room");
  }
  function groupTitle(x) { return LANG === "en" ? (GROUP_EN[x] || x) : x; }
  function fcMessage(msg) {
    if (LANG === "zh" || !msg) return msg;
    const m = msg.match(/^数据积累中（(\d+)\/(\d+) 天），暂不预测$/);
    if (m) return `Collecting data (${m[1]}/${m[2]} days) — no forecast yet`;
    if (msg === "数据还不够，先积累几天历史，才能预测") return t("fcEmpty");
    return msg;
  }
  function applyLang() {
    document.documentElement.lang = LANG === "zh" ? "zh-CN" : "en";
    document.title = t("title");
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = t(el.dataset.i18n);
    });
    const b = document.getElementById("btnLang");
    if (b) b.textContent = LANG === "zh" ? "EN" : "中";
    render();
  }

  /* ---------- 工具 ---------- */
  function ago(ts) {
    if (!ts) return "";
    const d = Math.max(0, Date.now() / 1000 - ts);
    if (d < 25) return t("ago_now");
    if (d < 90) return t("ago_min", 1);
    if (d < 3600) return t("ago_min", Math.round(d / 60));
    return t("ago_hour", Math.round(d / 3600));
  }

  function setLive(cls) {
    const el = $("#live");
    el.className = "live" + (cls ? " " + cls : "");
  }

  /* ---------- 数据源 ---------- */
  function connect() {
    // ?once=1：只取一次快照，不建立长连接。
    // 用于截图、打印、以及在没有 SSE 的代理后面排障。
    if (new URLSearchParams(location.search).has("once")) {
      fetch("/api/state")
        .then((r) => r.json())
        .then((snap) => {
          S.snap = snap;
          if (snap.layout && snap.layout.cols) S.layout = snap.layout;
          render();
        })
        .catch(() => setLive("off"));
      return;
    }

    const es = new EventSource("/events");
    es.onopen = () => setLive("on");
    es.onerror = () => setLive("warn");
    es.onmessage = (ev) => {
      let snap;
      try {
        snap = JSON.parse(ev.data);
      } catch (e) {
        return;
      }
      S.snap = snap;
      if (snap.layout && snap.layout.cols) S.layout = snap.layout;
      render();
    };
  }

  /* ---------- 渲染 ---------- */
  function render() {
    const snap = S.snap;
    if (!snap) return;

    $("#room").textContent = roomName(snap.room);
    $("#mode").textContent = t("mode_" + snap.mode) || snap.mode || "—";
    const isVideo = /\.(mp4|mov|m4v|avi|mkv|webm)$/i.test(snap.source || "");
    $("#btnReplay").style.display = isVideo ? "inline-block" : "none";

    if (snap.source) {
      $("#sub").textContent =
        t("subLive", snap.source) +
        (snap.fast ? t("demoTag") : "") +
        (snap.ended ? t("endedTag") : "");
    }

    const sm = snap.summary || {};
    $("#nFree").textContent = sm.free ?? "-";
    $("#nRes").textContent = sm.reserved ?? 0;
    $("#nOcc").textContent = sm.occupied ?? "-";
    $("#nAway").textContent = sm.away ?? "-";
    $("#nUnk").textContent = sm.unknown ?? "-";

    renderAlert(snap);
    renderAdvice(snap);
    renderGrid(snap.seats || []);
    if (S.sel) paintSheet();

    const live = snap.camera === "ok" || snap.camera === "mock";
    setLive(live ? "on" : "warn");

    // 摄像头没在跑时（待启动 / 离线）才显示"摄像头 + 启动"
    const camGroup = $("#camGroup");
    if (camGroup) {
      const idle = snap.camera === "idle" || snap.camera === "offline";
      camGroup.classList.toggle("show", idle);
    }
  }


  let startingCam = false;
  async function startCamera() {
    if (startingCam) return;
    const pick = $("#camPick");
    const idx = Number((pick || {}).value || 0);
    const btn = $("#btnStartCam");
    startingCam = true;
    if (btn) {
      btn.disabled = true;
      btn.textContent = t("starting");
    }
    try {
      const r = await fetch("/api/camera/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ index: idx }),
      });
      const d = await r.json().catch(() => ({}));
      if (d.ok) toast(t("camStarted", idx), "ok");
      else toast(t("camFailed", idx), "err");
    } catch (e) {
      toast(t("startFailed", e.message), "err");
    } finally {
      startingCam = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = t("start");
      }
    }
  }

  const DRIFT_WARN = 0.3; // 整幅画面变化超过 30% 就认为机位动了

  function renderAlert(snap) {
    const el = $("#alert");
    let msg = "";

    if (
      (snap.camera === "ok" || snap.camera === "mock") &&
      typeof snap.scene_drift === "number" &&
      snap.scene_drift >= DRIFT_WARN
    ) {
      msg = t("drift", Math.round(snap.scene_drift * 100));
      el.innerHTML = msg;
      el.classList.remove("hidden");
      return;
    }

    switch (snap.camera) {
      case "idle":
        msg = t("alIdle");
        break;
      case "offline":
        msg = t("alOffline") +
          '<button class="btn small-btn" id="btnReconnect" style="margin-top:8px">' +
          t("btnReconnect") + "</button>";
        break;
      case "ended":
        msg = t("alEnded");
        break;
      case "stalled":
        msg = t("alStalled");
        break;
      case "disabled":
        msg = t("alDisabled");
        break;
      case "no_reference":
        msg = t("alNoRef");
        break;
    }
    if (msg) {
      el.innerHTML = msg;
      const b = el.querySelector("#btnReconnect");
      if (b) {
        b.onclick = async () => {
          b.disabled = true;
          b.textContent = t("reconnecting");
          const r = await fetch("/api/camera/reconnect", { method: "POST" });
          const d = await r.json().catch(() => ({}));
          toast(d.ok ? t("reconnected") : t("stillBad", d.status || d.error || "?"),
                d.ok ? "ok" : "err");
        };
      }
      el.classList.remove("hidden");
    } else {
      el.classList.add("hidden");
    }
  }

  const ADVICE_MAP = {
    "现在空位充足，可以直接来": "adv_plenty",
    "还有位置，但不多": "adv_few",
    "现在满座，建议稍后": "adv_full",
    "还没有数据": "adv_nodata",
    "暂时看不到座位情况": "adv_hidden",
  };
  // 服务端下发的状态句（插一句中文就漏翻译，所以这里按模式匹配）
  const ENDED_EN = "Video finished — the result below is the last frame";
  const REASON_EN = {
    "相机不在线": "Camera offline",
    "画面卡住了": "Picture stalled",
    "还没拍空镜，无法判断": "No reference frame yet — cannot judge",
    "没有接相机": "No camera connected",
    "视频已播完": "Video finished",
    "数据不可用": "Data unavailable",
  };
  function adviceText(txt) {
    if (!txt) return "—";
    if (LANG === "zh") return txt;
    if (ADVICE_MAP[txt]) return t(ADVICE_MAP[txt]);
    if (txt === "视频已播完，下面是最后一帧的结果") return ENDED_EN;
    let m = txt.match(/^(.+)，暂时看不了座位情况$/);
    if (m && REASON_EN[m[1]]) return REASON_EN[m[1]] + " — seat data unavailable";
    m = txt.match(/^(.+)；(.+) 后预计更空$/);
    if (m && ADVICE_MAP[m[1]]) return t(ADVICE_MAP[m[1]]) + t("adv_later", m[2]);
    return txt;
  }

  function renderAdvice(snap) {
    const a = snap.advice || {};
    const box = $("#advice");
    box.className = "advice" + (a.level ? " " + a.level : "");
    $("#adviceText").textContent = adviceText(a.text);
    const parts = [];
    if (typeof a.free === "number") parts.push(t("advFree", a.free, a.total));
    if (a.unknown) parts.push(t("advUnk", a.unknown));
    $("#adviceSub").textContent = parts.join(" · ");
  }

  // 只有座位图变了才重建 DOM，否则每 2 秒重建会让动画和点击都发虚
  let gridSig = null;

  function buildCard(seat) {
    const el = document.createElement("button");
    el.className = "seat";
    el.innerHTML =
      '<span class="sid"></span><span class="st"></span><span class="ago"></span><i class="bar"></i>';
    el.addEventListener("click", () => openSheet(seat.id));
    S.nodes.set(seat.id, el);
    return el;
  }

  function rebuildGrid(seats) {
    const root = $("#grid");
    root.innerHTML = "";
    S.nodes.clear();
    const layout = S.layout || {};

    if (Array.isArray(layout.groups) && layout.groups.length) {
      // 真实房间版式：每个分区独立成块（隔断位 / A 桌 / B 桌）
      const byId = new Map(seats.map((s) => [s.id, s]));
      const placed = new Set();

      // 同一个 row 的分组并排放（比如 A 桌、B 桌本来就是并排的两张桌子）
      const rows = [];
      layout.groups.forEach((g, i) => {
        const r = Number.isInteger(g.row) ? g.row : 1000 + i;
        let bucket = rows.find((x) => x.row === r);
        if (!bucket) {
          bucket = { row: r, items: [] };
          rows.push(bucket);
        }
        bucket.items.push(g);
      });
      rows.sort((a, b) => a.row - b.row);

      rows.forEach(({ items }) => {
        const rowEl = document.createElement("div");
        rowEl.className = "group-row";
        items.forEach((g) => {
          const wrap = document.createElement("div");
          wrap.className = "group";
          if (g.title) {
            const titleEl = document.createElement("div");
            titleEl.className = "group-title";
            titleEl.textContent = groupTitle(g.title);
            wrap.appendChild(titleEl);
          }
          const n = g.cols || 4;
          const inner = document.createElement("div");
          inner.className = "seat-grid";
          inner.style.gridTemplateColumns = `repeat(${n}, minmax(0, 1fr))`;
          if (n <= 3) inner.style.maxWidth = n * 118 + "px"; // 两人/四人桌别拉成横条
          (g.seat_ids || []).forEach((id) => {
            const seat = byId.get(id);
            if (!seat) return;
            placed.add(id);
            inner.appendChild(buildCard(seat));
          });
          wrap.appendChild(inner);
          rowEl.appendChild(wrap);
        });
        root.appendChild(rowEl);
      });

      const rest = seats.filter((s) => !placed.has(s.id));
      if (rest.length) {
        const wrap = document.createElement("div");
        wrap.className = "group";
        const inner = document.createElement("div");
        inner.className = "seat-grid";
        inner.style.gridTemplateColumns = "repeat(5, minmax(0, 1fr))";
        rest.forEach((s) => inner.appendChild(buildCard(s)));
        wrap.appendChild(inner);
        root.appendChild(wrap);
      }
      return;
    }

    // 兜底：均匀网格
    const { cols = 5, aisle_after = 2 } = layout;
    const inner = document.createElement("div");
    inner.className = "seat-grid";
    inner.style.gridTemplateColumns = `repeat(${cols + 1}, minmax(0, 1fr))`;
    seats.forEach((seat, i) => {
      const el = buildCard(seat);
      const c = i % cols;
      const r = Math.floor(i / cols);
      el.style.gridColumn = String(c + 1 + (c > aisle_after ? 1 : 0));
      el.style.gridRow = String(r + 1);
      inner.appendChild(el);
    });
    root.appendChild(inner);
  }

  function renderGrid(seats) {
    const sig = JSON.stringify(S.layout) + "|" + seats.map((s) => s.id).join(",");
    if (sig !== gridSig) {
      gridSig = sig;
      rebuildGrid(seats);
    }

    seats.forEach((seat) => {
      const el = S.nodes.get(seat.id);
      if (!el) return;
      const ds = displayState(seat);
      el.dataset.state = ds;
      el.dataset.id = seat.id;
      $(".sid", el).textContent = seat.label;
      $(".st", el).textContent = stateText(ds);
      el.classList.toggle("conflict", !!seat.conflict);
      el.classList.toggle("corrected", !!seat.corrected);
      if (ds === "reserved") {
        applyCountdown(el, seat);
      } else {
        el.classList.remove("urgent");
        $(".ago", el).textContent =
          seat.state === "unknown"
            ? t("unknownData")
            : seat.corrected
            ? t("manualCheck")
            : ago(seat.updated);
      }
      el.title = `${seat.label}${
        seat.tags && seat.tags.length ? " · " + seat.tags.join(" / ") : ""
      }`;
    });
  }

  /* ---------- 空位趋势 ---------- */
  async function loadTrend() {
    try {
      const r = await fetch("/api/history?minutes=60");
      const d = await r.json();
      drawSpark(d.records || []);
    } catch (e) {
      /* 忽略 */
    }
  }

  function drawSpark(records) {
    const cv = $("#spark");
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = cv.clientWidth || 320;
    const h = 90;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    const ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (records.length < 2) {
      ctx.fillStyle = "#94a3b8";
      ctx.font = "12px -apple-system, sans-serif";
      ctx.fillText(t("fcEmpty"), 4, h / 2);
      return;
    }

    const total = records[records.length - 1].total || 15;
    const maxV = Math.max(total, ...records.map((r) => r.free), 1);
    const pad = 6;
    const x = (i) => (i / (records.length - 1)) * (w - pad * 2) + pad;
    const y = (v) => h - pad - (v / maxV) * (h - pad * 2);

    // 参考线
    ctx.strokeStyle = "#eef2f7";
    ctx.lineWidth = 1;
    for (const f of [0.5, 1]) {
      ctx.beginPath();
      ctx.moveTo(pad, y(maxV * f));
      ctx.lineTo(w - pad, y(maxV * f));
      ctx.stroke();
    }

    // 面积
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "rgba(22,163,74,0.22)");
    grad.addColorStop(1, "rgba(22,163,74,0.01)");
    ctx.beginPath();
    ctx.moveTo(x(0), y(records[0].free));
    records.forEach((r, i) => ctx.lineTo(x(i), y(r.free)));
    ctx.lineTo(x(records.length - 1), h - pad);
    ctx.lineTo(x(0), h - pad);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // 折线
    ctx.beginPath();
    records.forEach((r, i) => (i ? ctx.lineTo(x(i), y(r.free)) : ctx.moveTo(x(i), y(r.free))));
    ctx.strokeStyle = "#16a34a";
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.stroke();

    // 当前值
    const last = records[records.length - 1];
    ctx.fillStyle = "#16a34a";
    ctx.beginPath();
    ctx.arc(x(records.length - 1), y(last.free), 3.5, 0, Math.PI * 2);
    ctx.fill();

    $("#sparkNote").textContent = t("sparkLive", last.free);
  }

  /* ---------- 接下来几小时 ---------- */
  async function loadForecast() {
    try {
      const r = await fetch("/api/forecast?hours=3");
      const d = await r.json();
      const box = $("#fc");
      if (d.status !== "ok" || !d.points || !d.points.length) {
        box.innerHTML = `<span class="muted small">${
          fcMessage(d.message) || t("fcEmpty")
        }</span>`;
        return;
      }
      const now = d.points_now && typeof d.points_now.free === "number" ? d.points_now.free : null;
      let html = "";
      if (now !== null) {
        html += `<div class="chip now"><div class="t">${t("fcNow")}</div><div class="v">${now}</div><div class="p">${t("fcFree")}</div></div>`;
      }
      html += d.points
        .map(
          (p) =>
            `<div class="chip"><div class="t">${p.iso}</div><div class="v">${Math.round(
              p.pred_free
            )}</div><div class="p">${t("fcChance", Math.round(p.p_find * 100))}</div></div>`
        )
        .join("");
      box.innerHTML = html;
    } catch (e) {
      /* 忽略 */
    }
  }

  /* ---------- 预约 ---------- */
  function deviceId() {
    let id = localStorage.getItem("seat_device");
    if (!id) {
      id =
        window.crypto && crypto.randomUUID
          ? crypto.randomUUID()
          : "d" + Math.random().toString(36).slice(2) + Date.now().toString(36);
      localStorage.setItem("seat_device", id);
    }
    return id;
  }

  function myName() {
    return localStorage.getItem("seat_name") || t("defaultName");
  }

  function seatById(id) {
    return (S.snap && S.snap.seats ? S.snap.seats : []).find((s) => s.id === id);
  }

  // 预约优先：只要还有预约就显示"已约"，不让物理状态把它顶掉
  function displayState(seat) {
    return seat.reservation ? "reserved" : seat.state;
  }

  const URGENT_SEC = 120; // 剩不到 2 分钟就开始闪

  function applyCountdown(el, seat) {
    const r = seat.reservation;
    const now = Date.now() / 1000;
    const left = Math.max(0, r.expires - now);
    const total = Math.max(1, r.expires - r.created);
    $(".ago", el).textContent = fmtLeft(r.expires);
    el.style.setProperty("--p", Math.max(0, Math.min(100, (left / total) * 100)).toFixed(1) + "%");
    el.classList.toggle("urgent", left <= URGENT_SEC);
  }

  function tickReserved() {
    if (!S.snap) return;
    const now = Date.now() / 1000;
    (S.snap.seats || []).forEach((seat) => {
      if (!seat.reservation) return;
      const el = S.nodes.get(seat.id);
      if (el) applyCountdown(el, seat);
    });
    const c = document.getElementById("resvCount");
    if (c && S.sel) {
      const seat = seatById(S.sel);
      if (seat && seat.reservation) c.textContent = fmtLeft(seat.reservation.expires);
    }
  }

  function fmtLeft(expires) {
    const left = Math.max(0, Math.floor(expires - Date.now() / 1000));
    const m = Math.floor(left / 60);
    const s = left % 60;
    return m + ":" + String(s).padStart(2, "0");
  }

  function escapeHtml(t) {
    return String(t).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
    );
  }

  let toastTimer = null;

  function toast(msg, kind) {
    let el = document.getElementById("toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "toast";
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.className = "toast show " + (kind || "ok");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.className = "toast";
    }, 3200);
  }

  async function reserveSeat(id) {
    // 名字只问一次：第二次预约直接用记住的称呼，
    // 演示录屏时就不会弹出原生输入框。
    const saved = localStorage.getItem("seat_name");
    if (!saved) {
      const name = prompt(t("promptName"), t("defaultName"));
      if (name === null) return;
      localStorage.setItem("seat_name", (name || t("defaultName")).trim().slice(0, 12) || t("defaultName"));
    }
    const res = await fetch("/api/reserve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seat_id: id, device: deviceId(), name: myName() }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast(d.error || t("reserveFailed"), "err");
      return;
    }
    const r = d.reservation;
    const secs = r ? Math.max(0, Math.round(r.left)) : 600;
    toast(
      secs >= 120 ? t("reservedMin", Math.round(secs / 60)) : t("reservedSec", secs),
      "ok"
    );
  }

  async function cancelReserve(id) {
    const res = await fetch("/api/release", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seat_id: id, device: deviceId() }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast(d.error || t("cancelFailed"), "err");
      return;
    }
    toast(t("cancelOk"), "ok");
  }

  /* ---------- 座位详情弹层 ---------- */
  function paintSheet() {
    const seat = S.sel ? seatById(S.sel) : null;
    if (!seat) return;
    const ds = displayState(seat);

    $("#sheetTitle").textContent = seat.label;
    let meta = t("metaSystem", stateText(ds));
    if (ds !== seat.state) meta += t("metaActual", stateText(seat.state));
    meta += t("metaUpdated", ago(seat.updated));
    $("#sheetMeta").textContent = meta;

    const r = seat.reservation;
    const mine = r && r.owner === deviceId();
    let html = "";

    if (ds === "reserved") {
      html =
        `<div class="resv-line">${mine ? t("reserveMine") : escapeHtml(r.name) + t("reserveOther", "")}` +
        ` · <b id="resvCount">${fmtLeft(r.expires)}</b>${t("reserveAfter")}</div>`;
      if (seat.conflict) {
        html += '<div class="resv-warn">' +
          (seat.conflict === "away" ? t("conflictAway") : t("conflictOcc")) + "</div>";
      }
      if (mine) html += `<button class="btn small-btn" id="btnCancelResv">${t("cancelResv")}</button>`;
    } else if (seat.state === "free") {
      html =
        `<button class="btn ok" id="btnReserve">${t("reserveBtn")}</button>` +
        '<p class="muted small" style="margin:8px 0 0">' + t("reserveHint") + "</p>";
    } else if (seat.state === "occupied") {
      html = `<div class="muted small">${t("noReserveOcc")}</div>`;
    } else if (seat.state === "away") {
      html = `<div class="muted small">${t("noReserveAway")}</div>`;
    } else {
      html = `<div class="muted small">${t("noReserveUnk")}</div>`;
    }

    if (seat.corrected && ds !== "reserved") {
      html = `<div class="corr-line">${t("correctedLine", stateText(seat.corrected))}</div>` + html;
    }

    const box = $("#sheetReserve");
    box.innerHTML = html;
    const b1 = $("#btnReserve");
    if (b1) b1.onclick = () => reserveSeat(seat.id);
    const b2 = $("#btnCancelResv");
    if (b2) b2.onclick = () => cancelReserve(seat.id);
  }

  function openSheet(id) {
    S.sel = id;
    paintSheet();
    $("#sheet").classList.remove("hidden");
  }

  function closeSheet() {
    $("#sheet").classList.add("hidden");
    S.sel = null;
  }

  async function report(says) {
    if (!S.sel) return;
    const id = S.sel;
    try {
      const res = await fetch("/api/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seat_id: id, says, device: deviceId() }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(d.error || t("submitFailed"), "err");
        return;
      }
      toast(says === "person" ? t("markedPerson") : t("markedEmpty"), "ok");
      // 关掉弹层，否则遮罩挡住页面，看不出卡片已经变了
      closeSheet();
    } catch (e) {
      toast(t("submitFailNet"), "err");
    }
  }

  /* ---------- 启动 ---------- */
  function boot() {
    $("#btnStartCam").addEventListener("click", startCamera);
    $("#btnLang").addEventListener("click", () => {
      LANG = LANG === "zh" ? "en" : "zh";
      localStorage.setItem("seat_lang", LANG);
      applyLang();
      toast(t("switched"), "ok");
    });
    applyLang();

    $("#btnReplay").addEventListener("click", async () => {
      const r = await fetch("/api/replay", { method: "POST" });
      const d = await r.json().catch(() => ({}));
      toast(d.ok ? t("replayed") : (d.message || d.error || t("replayFailed")), d.ok ? "ok" : "err");
    });

    $("#sheetClose").addEventListener("click", closeSheet);
    $("#sheet").addEventListener("click", (e) => {
      if (e.target.id === "sheet") closeSheet();
    });
    document.querySelectorAll("[data-says]").forEach((b) =>
      b.addEventListener("click", () => report(b.dataset.says))
    );
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeSheet();
    });

    connect();
    loadTrend();
    loadForecast();
    setInterval(tickReserved, 1000);
    setInterval(loadTrend, 60_000);
    setInterval(loadForecast, 300_000);
    window.addEventListener("resize", () => {
      if (S.snap) loadTrend();
    });
  }

  boot();
})();
