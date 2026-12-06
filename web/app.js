/* 座位地图前端：SSE 实时推送 + 空位趋势 + 纠错 */
(() => {
  const $ = (sel, root = document) => root.querySelector(sel);
  const S = {
    snap: null,
    layout: { cols: 5, aisle_after: 2 },
    nodes: new Map(),
    sel: null,
  };

  const STATE_TEXT = { free: "空", reserved: "已约", occupied: "占用", away: "暂离", unknown: "未知" };
  const MODE_TEXT = { diff: "差分模式", yolo: "视觉模型", mock: "演示数据" };

  /* ---------- 工具 ---------- */
  function ago(ts) {
    if (!ts) return "";
    const d = Math.max(0, Date.now() / 1000 - ts);
    if (d < 25) return "刚刚";
    if (d < 90) return "1 分钟前";
    if (d < 3600) return Math.round(d / 60) + " 分钟前";
    return Math.round(d / 3600) + " 小时前";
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

    $("#room").textContent = snap.room || "自习室";
    $("#mode").textContent = MODE_TEXT[snap.mode] || snap.mode || "—";
    const isVideo = /\.(mp4|mov|m4v|avi|mkv|webm)$/i.test(snap.source || "");
    $("#btnReplay").style.display = isVideo ? "inline-block" : "none";

    if (snap.source) {
      $("#sub").textContent =
        `实时分析 · ${snap.source}` +
        (snap.fast ? " · 演示时序" : "") +
        (snap.ended ? " · 已播完" : "");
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
  }

  const DRIFT_WARN = 0.3; // 整幅画面变化超过 30% 就认为机位动了

  function renderAlert(snap) {
    const el = $("#alert");
    let msg = "";

    // 优先级最高：机位偏移会让所有座位同时误判，比任何单座问题都严重
    if (
      (snap.camera === "ok" || snap.camera === "mock") &&
      typeof snap.scene_drift === "number" &&
      snap.scene_drift >= DRIFT_WARN
    ) {
      msg =
        `<strong>画面变化异常（${Math.round(snap.scene_drift * 100)}%）。</strong>` +
        "摄像头可能被移动过，或光照整体变了——此刻所有座位的判断都不可信。" +
        '请到 <a href="/calibrate">标定页</a> 重新点「拍空镜」。';
      el.innerHTML = msg;
      el.classList.remove("hidden");
      return;
    }

    switch (snap.camera) {
      case "idle":
        msg =
          "<strong>摄像头还没有启动。</strong>在你点「开始」之前，程序不会打开摄像头。" +
          '<div style="display:flex;gap:8px;margin-top:10px;align-items:center;flex-wrap:wrap">' +
          '<select id="camPick" style="padding:5px 8px;border:1px solid #d8d8d8;border-radius:8px;background:#fff">' +
          [0, 1, 2, 3].map((i) => `<option value="${i}">摄像头 ${i}</option>`).join("") +
          "</select>" +
          '<button class="btn small-btn" id="btnStartCam">开始分析</button>' +
          "</div>" +
          '<div style="margin-top:6px;font-size:12px;color:#8a8a8a">' +
          "内置摄像头一般是 0，外接 USB 通常是 1 或 2；选错了下面会提示「相机离线」。</div>";
        break;
      case "offline":
        msg =
          "<strong>相机离线。</strong>请检查连接线，并确认没有别的程序占用摄像头" +
          "（腾讯会议 / Zoom / 微信视频 / Photo Booth）。<br>" +
          '<button class="btn small-btn" id="btnReconnect" style="margin-top:8px">' +
          "重试连接摄像头</button>";
        break;
      case "ended":
        msg =
          "<strong>视频已播放完毕。</strong>分析结果停留在最后一帧，不再更新。" +
          "重新上传可再分析一遍；接摄像头时才是持续实时分析。";
        break;
      case "stalled":
        msg = "<strong>画面卡住了。</strong>超过 8 秒没有新画面，下面的状态可能已经过时。";
        break;
      case "disabled":
        msg =
          "<strong>没有接相机。</strong>可以在 <a href=\"/calibrate\">标定页</a> 上传一段录像，" +
          "或者用 <code>--source 0</code> 接上摄像头。";
        break;
      case "no_reference":
        msg =
          '<strong>还没拍空镜。</strong>先打开 <a href="/calibrate">标定页</a>：' +
          "房间空着时点「拍空镜」；没有相机的话，也可以在那里上传一段录像。";
        break;
    }
    if (msg) {
      el.innerHTML = msg;
      const sb = el.querySelector("#btnStartCam");
      if (sb) {
        sb.onclick = async () => {
          const idx = Number(($("#camPick") || {}).value || 0);
          sb.disabled = true;
          sb.textContent = "正在启动…";
          const r = await fetch("/api/camera/start", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ index: idx }),
          });
          const d = await r.json().catch(() => ({}));
          if (d.ok) {
            toast("摄像头已启动", "ok");
          } else {
            toast("这个摄像头打不开，换一个编号试试", "err");
            sb.disabled = false;
            sb.textContent = "开始分析";
          }
        };
      }
      const b = el.querySelector("#btnReconnect");
      if (b) {
        b.onclick = async () => {
          b.disabled = true;
          b.textContent = "正在连接…";
          const r = await fetch("/api/camera/reconnect", { method: "POST" });
          const d = await r.json().catch(() => ({}));
          toast(
            d.ok ? "摄像头已连上" : `还是不行：${d.status || d.error || "未知"}`,
            d.ok ? "ok" : "err"
          );
        };
      }
      el.classList.remove("hidden");
    } else {
      el.classList.add("hidden");
    }
  }

  function renderAdvice(snap) {
    const a = snap.advice || {};
    const box = $("#advice");
    box.className = "advice" + (a.level ? " " + a.level : "");
    $("#adviceText").textContent = a.text || "—";
    const parts = [];
    if (typeof a.free === "number") parts.push(`当前 ${a.free}/${a.total} 个空位`);
    if (a.unknown) parts.push(`${a.unknown} 个座位暂时看不到`);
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
            const t = document.createElement("div");
            t.className = "group-title";
            t.textContent = g.title;
            wrap.appendChild(t);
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
      $(".st", el).textContent = STATE_TEXT[ds] || ds;
      el.classList.toggle("conflict", !!seat.conflict);
      el.classList.toggle("corrected", !!seat.corrected);
      if (ds === "reserved") {
        applyCountdown(el, seat);
      } else {
        el.classList.remove("urgent");
        $(".ago", el).textContent =
          seat.state === "unknown"
            ? "无数据"
            : seat.corrected
            ? "人工核对"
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
      ctx.fillText("数据还不够，等一会儿再来看", 4, h / 2);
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

    $("#sparkNote").textContent = `最近一小时空位变化，现在 ${last.free} 个`;
  }

  /* ---------- 接下来几小时 ---------- */
  async function loadForecast() {
    try {
      const r = await fetch("/api/forecast?hours=3");
      const d = await r.json();
      const box = $("#fc");
      if (d.status !== "ok" || !d.points || !d.points.length) {
        box.innerHTML = `<span class="muted small">${
          d.message || "数据还不够，先积累几天历史，才能预测"
        }</span>`;
        return;
      }
      const now = d.points_now && typeof d.points_now.free === "number" ? d.points_now.free : null;
      let html = "";
      if (now !== null) {
        html += `<div class="chip now"><div class="t">现在</div><div class="v">${now}</div><div class="p">空位</div></div>`;
      }
      html += d.points
        .map(
          (p) =>
            `<div class="chip"><div class="t">${p.iso}</div><div class="v">${Math.round(
              p.pred_free
            )}</div><div class="p">${Math.round(p.p_find * 100)}% 有座</div></div>`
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
    return localStorage.getItem("seat_name") || "同学";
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
      const name = prompt("留个称呼，别人看到就知道是谁约的（可以留空）", "同学");
      if (name === null) return;
      localStorage.setItem("seat_name", (name || "同学").trim().slice(0, 12) || "同学");
    }
    const res = await fetch("/api/reserve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seat_id: id, device: deviceId(), name: myName() }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast(d.error || "预约失败", "err");
      return;
    }
    const r = d.reservation;
    const secs = r ? Math.max(0, Math.round(r.left)) : 600;
    toast(
      secs >= 120 ? `已为你保留 ${Math.round(secs / 60)} 分钟` : `已为你保留 ${secs} 秒`,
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
      toast(d.error || "取消失败", "err");
      return;
    }
    toast("已取消预约", "ok");
  }

  /* ---------- 座位详情弹层 ---------- */
  function paintSheet() {
    const seat = S.sel ? seatById(S.sel) : null;
    if (!seat) return;
    const ds = displayState(seat);

    $("#sheetTitle").textContent = seat.label;
    let meta = `系统判断：${STATE_TEXT[ds] || ds}`;
    if (ds !== seat.state) meta += `（实际：${STATE_TEXT[seat.state] || seat.state}）`;
    meta += ` · ${ago(seat.updated)}更新`;
    $("#sheetMeta").textContent = meta;

    const r = seat.reservation;
    const mine = r && r.owner === deviceId();
    let html = "";

    if (ds === "reserved") {
      html =
        `<div class="resv-line">${mine ? "你已预约" : escapeHtml(r.name) + " 已预约"}` +
        ` · <b id="resvCount">${fmtLeft(r.expires)}</b> 后自动释放</div>`;
      if (seat.conflict) {
        html +=
          '<div class="resv-warn">摄像头看到这个座位' +
          (seat.conflict === "away" ? "上有物品（暂离）" : "已经有人在坐") +
          "，可能被人先占了。</div>";
      }
      if (mine) html += '<button class="btn small-btn" id="btnCancelResv">取消预约</button>';
    } else if (seat.state === "free") {
      html =
        '<button class="btn ok" id="btnReserve">预约这个座位（保留 10 分钟）</button>' +
        '<p class="muted small" style="margin:8px 0 0">' +
        "预约只是先在页面上占个位，不会真的锁住椅子；到了没人坐，10 分钟后自动释放。</p>";
    } else if (seat.state === "occupied") {
      html = '<div class="muted small">这个座位有人，不能预约</div>';
    } else if (seat.state === "away") {
      html = '<div class="muted small">这个座位东西还在（暂离），不能预约</div>';
    } else {
      html = '<div class="muted small">看不到这个座位的情况，暂时不能预约</div>';
    }

    if (seat.corrected && ds !== "reserved") {
      html =
        `<div class="corr-line">你看到的"${STATE_TEXT[seat.corrected]}"来自人工核对，` +
        `5 分钟后自动交还摄像头。</div>` + html;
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
        toast(d.error || "提交失败", "err");
        return;
      }
      toast(says === "person" ? "已标记为有人，5 分钟内以此为准" : "已标记为空位，5 分钟内以此为准", "ok");
      // 关掉弹层，否则遮罩挡住页面，看不出卡片已经变了
      closeSheet();
    } catch (e) {
      toast("提交失败，检查网络", "err");
    }
  }

  /* ---------- 启动 ---------- */
  function boot() {
    $("#btnReplay").addEventListener("click", async () => {
      const r = await fetch("/api/replay", { method: "POST" });
      const d = await r.json().catch(() => ({}));
      toast(d.ok ? "已从头重播" : d.message || d.error || "重播失败", d.ok ? "ok" : "err");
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
