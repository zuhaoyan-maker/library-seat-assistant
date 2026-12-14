# -*- coding: utf-8 -*-
"""把 v6 增量（夜间主题 / 离线问答小助手 / 跨设备同步）注入公开演示页。
原有逻辑一行不动，只追加 CSS/JS 两块，并订正两处会与新增功能矛盾的登录说明。
"""
import io, os, sys, hashlib
sys.stdout.reconfigure(encoding="utf-8")

BASE = os.path.dirname(os.path.abspath(__file__))
CSS = io.open(os.path.join(BASE, "v6_addons.css"), encoding="utf-8").read()
JS = io.open(os.path.join(BASE, "v6_addons.js"), encoding="utf-8").read()

HINT_ZH_OLD = '"login.hint": "输入邮箱即可在这台设备上记住你的偏好区域和预约称呼。公开演示版没有服务器：不会发送验证邮件、不校验密码，邮箱只保存在你自己的浏览器里，换设备或清缓存后不会同步。"'
HINT_ZH_NEW = '"login.hint": "输入邮箱即可在这台设备上记住你的偏好区域和预约称呼。公开演示版没有服务器：不会发送验证邮件、不校验密码，邮箱只保存在你自己的浏览器里。换设备时用下面的同步链接或同步码把设置带走。"'
HINT_EN_OLD = '"login.hint": "Enter an email to keep your preferred area and reservation name on this device. This public demo has no server: no verification email, no password check, and the address stays only in your own browser — it will not sync across devices."'
HINT_EN_NEW = '"login.hint": "Enter an email to keep your preferred area and reservation name on this device. This public demo has no server: no verification email, no password check, and the address stays only in your own browser. Use the sync link or sync code below to carry your settings to another device."'

# 隔断位 7 个座位要横排一行；源页面写成 4 列会折成 4+3 两行，与问答口径冲突。
# SNAP 和 SM 各有一处，两处一起订正。
LAYOUT_OLD = '{"title": "隔断位", "cols": 4'
LAYOUT_NEW = '{"title": "隔断位", "cols": 7'

# 英文界面残留的中文、文件上传控件的浏览器原生文案、静态快照统计不刷新。
# 这些都在队友原页 index-fixed.html 上做替换，重跑构建不会退回旧版。
# 每项 = (原文, 新文, 标记, 期望命中数)
PATCHES = [
    # 1. 顶部版本条走 i18n，英文界面不再显示中文
    (u'<div class="pubnote">公开演示版 v5 · 数据内置在页面里，打开就能用 · 代码仓库：',
     u'<div class="pubnote"><span data-i18n="pubnote.text">公开演示版 v5 · 数据内置在页面里，打开就能用 · 代码仓库：</span>',
     'pubnote.span', 1),
    (u'"header.sub": "公开演示 · 离线数据",',
     u'"pubnote.text": "公开演示版 v5 · 数据内置在页面里，打开就能用 · 代码仓库：",\n      "header.sub": "公开演示 · 离线数据",',
     'pubnote.zh', 1),
    (u'"header.sub": "Public demo · offline data",',
     u'"pubnote.text": "Public demo v5 · data is built into the page, open and use · Repo:",\n      "header.sub": "Public demo · offline data",',
     'pubnote.en', 1),
    # 2. 语言按钮与语言小标题
    (u'"header.lang": "中文",', u'"header.lang": "Chinese",', 'lang.en', 1),
    (u'<h4>EN / 中文</h4>',
     u'<h4 data-i18n="tool.langTitle">EN / 中文</h4>',
     'lang.title', 1),
    (u'"header.lang": "EN",',
     u'"tool.langTitle": "EN / 中文",\n      "header.lang": "EN",', 'lang.title.zh', 1),
    (u'"header.lang": "Chinese",',
     u'"tool.langTitle": "EN / Chinese",\n      "header.lang": "Chinese",', 'lang.title.en', 1),
    # 3. 统计区的 aria-label 也跟着语言走
    (u'<section class="stats" aria-label="座位统计（2026-12-05 录像离线快照）">',
     u'<section class="stats" aria-label="座位统计（2026-12-05 录像离线快照）" data-i18n-aria="stats.aria">',
     'stats.aria.attr', 1),
    (u'"pubnote.text": "公开演示版 v5 · 数据内置在页面里，打开就能用 · 代码仓库：",\n      "header.sub"',
     u'"pubnote.text": "公开演示版 v5 · 数据内置在页面里，打开就能用 · 代码仓库：",\n      "stats.aria": "座位统计（2026-12-05 录像离线快照）",\n      "header.sub"',
     'stats.aria.zh', 1),
    (u'"pubnote.text": "Public demo v5 · data is built into the page, open and use · Repo:",\n      "header.sub"',
     u'"pubnote.text": "Public demo v5 · data is built into the page, open and use · Repo:",\n      "stats.aria": "Seat status (offline snapshot from 2026-12-05 video)",\n      "header.sub"',
     'stats.aria.en', 1),
    (u'''    document.querySelectorAll("[data-i18n-title]").forEach((el) => {
      el.title = t(el.dataset.i18nTitle);
    });''',
     u'''    document.querySelectorAll("[data-i18n-title]").forEach((el) => {
      el.title = t(el.dataset.i18nTitle);
    });
    document.querySelectorAll("[data-i18n-aria]").forEach((el) => {
      el.setAttribute("aria-label", t(el.dataset.i18nAria));
    });''',
     'applyStatic.aria', 1),
    # 4. 文件选择：原生 input 的「选择文件 / 未选择任何文件」由浏览器语言决定，
    #    改成自定义 label，文案走 i18n，选完显示文件名
    (u'<input type="file" id="videoFile" accept="video/*,.mp4,.mov,.m4v,.avi,.mkv,.webm">',
     u'<input type="file" id="videoFile" accept="video/*,.mp4,.mov,.m4v,.avi,.mkv,.webm" hidden>\n'
     u'        <label class="filepick" for="videoFile"><span class="filepick-btn" data-i18n="src.upload.choose">选择文件</span>'
     u'<span class="filepick-name" id="videoFileName" data-i18n="src.upload.none">未选择任何文件</span></label>',
     'filepick.html', 1),
    (u'"src.upload.pick": "选择视频文件",',
     u'"src.upload.choose": "选择文件", "src.upload.none": "未选择任何文件",\n      "src.upload.pick": "选择视频文件",',
     'filepick.zh', 1),
    (u'"src.upload.pick": "Choose a video",',
     u'"src.upload.choose": "Choose file", "src.upload.none": "No file chosen",\n      "src.upload.pick": "Choose a video",',
     'filepick.en', 1),
    # 5. 分组名、区域胶囊、视频源选项、括号等长短语优先替换
    (u'  const PHRASE = [\n',
     u'  const PHRASE = [\n'
     u'    ["隔断位", "Booths"], ["A 桌", "Table A"], ["B 桌", "Table B"],\n'
     u'    ["RTSP 网络相机", "RTSP network camera"], ["接口 ", "Camera "], ["）", ")"],\n',
     'phrase.extra', 1),
    # 5b. 英文界面用英文房间名（原来只在云端版做，GitHub 版也要一致）
    (u'    $("#room").textContent = snap.room || "自习室";',
     u'    $("#room").textContent = (document.documentElement.lang === "en")\n'
     u'      ? "Harmonia D study room" : (snap.room || "自习室");',
     'room.en', 1),
    # 6. 状态常量按语言取值：切语言会 reload，常量在初始化时定下来即可
    (u'  const STATE_TEXT = { free: "空", reserved: "已约", occupied: "占用", away: "暂离", unknown: "未知" };',
     u'  const STATE_TEXT = ((window.SEAT_I18N && window.SEAT_I18N.lang() === "en"))\n'
     u'    ? { free: "Free", reserved: "Reserved", occupied: "Occupied", away: "Away", unknown: "Unknown" }\n'
     u'    : { free: "空", reserved: "已约", occupied: "占用", away: "暂离", unknown: "未知" };',
     'state.en', 1),
    # 7. 静态快照：改座位状态/预约后重算 summary 与 advice，再推给页面
    (u'  function pushSnap(){',
     u'''  function recalcSummary(){
    var sm={free:0,reserved:0,occupied:0,away:0,unknown:0,total:0};
    (SNAP.seats||[]).forEach(function(s){
      var d = s.reservation ? 'reserved' : (s.state || 'unknown');
      if(!(d in sm)) d='unknown';
      sm[d]++; sm.total++;
    });
    SNAP.summary=sm;
    if(SNAP.advice){ SNAP.advice.free=sm.free; SNAP.advice.total=sm.total; SNAP.advice.unknown=sm.unknown; }
  }
  function pushSnap(){''',
     'recalc.def', 1),
    (u'        pushSnap();',
     u'        recalcSummary();\n        pushSnap();', 'recalc.calls', 3),
]


def build(src, dst):
    s = io.open(src, encoding="utf-8").read()
    orig_len = len(s)
    assert "v6-addon-marker" not in s, "already patched: " + src
    assert s.count("</style>") == 1, "unexpected </style> count in " + src
    assert s.count("</body>") == 1, "unexpected </body> count in " + src

    for a, b, tag in [(HINT_ZH_OLD, HINT_ZH_NEW, "hint.zh"),
                      (HINT_EN_OLD, HINT_EN_NEW, "hint.en")]:
        assert s.count(a) == 1, "missing " + tag + " in " + src
        s = s.replace(a, b)

    assert s.count(LAYOUT_OLD) == 2, "missing booth layout in " + src
    s = s.replace(LAYOUT_OLD, LAYOUT_NEW)

    for old, new, tag, n in PATCHES:
        assert s.count(old) == n, "patch %s: expected %d, got %d in %s" % (tag, n, s.count(old), src)
        s = s.replace(old, new, n)

    # 直接把 CSS 追加进原有 <style> 块，不能再套一层 <style>：
    # style 元素是 raw text，嵌套标签会让第一行规则被当成畸形选择器丢掉。
    css_block = "\n/* v6-addon-marker: css */\n" + CSS + "\n"
    s = s.replace("</style>", css_block + "</style>", 1)

    js_block = "\n<!-- v6-addon-marker: js -->\n<script id=\"v6-addons\">\n" + JS + "\n</script>\n"
    s = s.replace("</body>", js_block + "</body>", 1)

    io.open(dst, "w", encoding="utf-8", newline="").write(s)
    return orig_len, len(s), hashlib.sha256(s.encode("utf-8")).hexdigest()[:16]


if __name__ == "__main__":
    src, dst = sys.argv[1], sys.argv[2]
    a, b, h = build(src, dst)
    print("src_bytes=%d dst_bytes=%d delta=+%d sha=%s" % (a, b, b - a, h))
    print("dst=", dst)
