# -*- coding: utf-8 -*-
"""把 index-v6.html 改造成接云端账号的 index.html（输出到 site/）。"""
import io, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(ROOT, "site")

src = io.open(os.path.join(ROOT, "index-v6.html"), encoding="utf-8").read()
addon = io.open(os.path.join(ROOT, "src", "v6", "v6_addons.js"), encoding="utf-8").read()
cloudps = io.open(os.path.join(HERE, "v7_cloud.js"), encoding="utf-8").read()

def must(cond, msg):
    if not cond:
        print("FAIL:", msg)
        sys.exit(1)

# ---------- 1. 登录面板 HTML ----------
SHEET = u'''<!-- 登录：邮箱验证码由云端账号服务发出，偏好存云端，换设备登同一邮箱即恢复 -->
<div class="sheet hidden" id="loginSheet" role="dialog" aria-modal="true">
  <div class="sheet-box">
    <h3 data-i18n="login.title">邮箱登录</h3>
    <p class="muted small" data-i18n="login.hint"></p>
    <p class="muted small" id="loginState"></p>
    <div class="fld"><label data-i18n="login.email">邮箱</label>
      <input id="loginName" type="email" inputmode="email" data-i18n-ph="login.email.ph" placeholder="name@example.com" autocomplete="email"></div>
    <div class="fld"><label data-i18n="login.code.label">验证码</label>
      <input id="loginCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" data-i18n-ph="login.code.ph2" placeholder="6 位数字"></div>
    <button class="btn ghost" id="loginSend" type="button" data-i18n="login.send">获取验证码</button>
    <p class="muted small" id="loginSendState"></p>
    <button class="btn ok" id="loginSubmit" data-i18n="login.submit">登录</button>
    <button class="btn ghost hidden" id="loginOut" data-i18n="login.out">退出登录</button>
    <button class="btn ghost" id="loginClose" data-i18n="common.close">关闭</button>
  </div>
</div>

'''
a = src.index(u"<!-- 登录：公开静态版用邮箱标识本机身份")
b = src.index(u"<!-- 工具抽屉 -->")
src = src[:a] + SHEET + src[b:]

# ---------- 2. doLogin / doLogout ----------
A = src.index(u"  function doLogin() {")
B = src.index(u"  /* ---------- 抽屉 ---------- */")
NEWLOGIN = u'''  function doLogin() {
    const email = ($("#loginName").value || "").trim().toLowerCase();
    if (!emailOk(email)) { toast(t("login.bad"), "err"); $("#loginName").focus(); return; }
    const code = (($("#loginCode") || {}).value || "").trim();
    if (!window.SeatCloud) { toast(t("login.offline"), "err"); return; }
    if (!code) { toast(t("login.needCode"), "err"); $("#loginCode") && $("#loginCode").focus(); return; }
    const stEl = $("#loginSendState");
    if (stEl) stEl.textContent = t("login.checking");
    window.SeatCloud.verify(email, code).then((r) => {
      if (!r || !r.ok) { if (stEl) stEl.textContent = (r && r.msg) || t("login.badCode"); return; }
      if (stEl) stEl.textContent = "";
      localStorage.setItem("seat_account", JSON.stringify({ email: r.email, name: r.name || "", ts: Date.now() }));
      // 会话里攒的设置搬进持久层，避免登录那一刻丢偏好
      ["pref"].forEach((k) => {
        const v = sessionStorage.getItem("seat_" + k);
        if (v !== null) localStorage.setItem("seat_" + k, v);
      });
      closeLogin(); renderAcct();
      toast(t("login.ok", { email: r.email }));
      loadPreference();
      window.SeatCloud.pull();
    }).catch(() => { if (stEl) stEl.textContent = t("login.badCode"); });
  }
  function doLogout() {
    if (window.SeatCloud) window.SeatCloud.logout();
    ["pref", "seat_token", "seat_account", "seat_name"].forEach((k) => {
      localStorage.removeItem(k.startsWith("seat_") ? k : "seat_" + k);
    });
    closeLogin();
    renderAcct();
    toast(t("login.guest"));
  }

'''
src = src[:A] + NEWLOGIN + src[B:]

# ---------- 3. set() 变更后推云端 ----------
OLD_SET = u'''  function set(k, v) {
    try { box().setItem("seat_" + k, JSON.stringify(v)); } catch (e) {}
  }'''
NEW_SET = u'''  function set(k, v) {
    try { box().setItem("seat_" + k, JSON.stringify(v)); } catch (e) {}
    // 常坐区域和预约称呼都推到云端，换设备才拿得回来
    if ((k === "pref" || k === "name") && window.SeatCloud) window.SeatCloud.queuePush();
  }'''
must(src.count(OLD_SET) == 1, "set() 锚点")
src = src.replace(OLD_SET, NEW_SET, 1)

# ---------- 3b. 英文界面用英文房间名 ----------
OLD_ROOM = u'    $("#room").textContent = snap.room || "自习室";'
NEW_ROOM = u'    $("#room").textContent = (document.documentElement.lang === "en")\n      ? "Harmonia D study room" : (snap.room || "自习室");'
# 房间名订正已下放到 build_v6.py；这里兼容仍由旧版 v6 生成的输入
if src.count(OLD_ROOM) == 1:
    src = src.replace(OLD_ROOM, NEW_ROOM, 1)
else:
    must(u"Harmonia D study room" in src, "room 标题已由 v6 构建写入")

# ---------- 4b. 放行云服务域名，否则会被页面自带的 mock fetch 吞掉 ----------
OLD_FETCH = u"    if(u.indexOf('formsubmit.co')>=0) return REAL_FETCH(url,opt);"
NEW_FETCH = OLD_FETCH + u"\n    // 云端账号与偏好同步走真网络，别被 mock 拦掉\n    if(u.indexOf('seat-assist.app.workbuddy.host')>=0) return REAL_FETCH(url,opt);"
must(src.count(OLD_FETCH) == 1, "mock fetch 锚点")
src = src.replace(OLD_FETCH, NEW_FETCH, 1)

# ---------- 4. 给 addon 的桥 ----------
ANCHOR = u'''      result.textContent = t("pref.warmup");
    }
  }'''
BRIDGE = ANCHOR + u'''

  /* 云端模块要用到页面内部状态，开两个口子 */
  window.__seatRefreshAcct = renderAcct;
  window.__seatApplyCloud = function (ids) {
    if (!Array.isArray(ids) || !ids.length) return;
    PREF = ids.slice();
    set("pref", PREF);
    renderPrefChips();
    loadPreference();
  };'''
must(src.count(ANCHOR) == 1, "loadPreference 锚点")
src = src.replace(ANCHOR, BRIDGE, 1)

# ---------- 5. 词条 ----------
OLD_HINT_ZH = u'"login.hint": "输入邮箱即可在这台设备上记住你的偏好区域和预约称呼。公开演示版没有服务器：不会发送验证邮件、不校验密码，邮箱只保存在你自己的浏览器里。换设备时用下面的同步链接或同步码把设置带走。",'
NEW_HINT_ZH = u'"login.hint": "填邮箱、点「获取验证码」，把邮件里的 6 位数字填进去即可登录，新邮箱会自动注册。登录后常坐区域和预约称呼存在云端，换设备用同一个邮箱登进来就会恢复。",'
must(src.count(OLD_HINT_ZH) == 1, "login.hint zh")
src = src.replace(OLD_HINT_ZH, NEW_HINT_ZH, 1)

OLD_HINT_EN = u'"login.hint": "Enter an email to keep your preferred area and reservation name on this device. This public demo has no server: no verification email, no password check, and the address stays only in your own browser. Use the sync link or sync code below to carry your settings to another device.",'
NEW_HINT_EN = u'"login.hint": "Enter an email, tap \'Send code\', and type the six digits from the mail to sign in. A new address is registered automatically. Your usual area and reservation name are then stored in the cloud and come back on any device you sign in from.",'
must(src.count(OLD_HINT_EN) == 1, "login.hint en")
src = src.replace(OLD_HINT_EN, NEW_HINT_EN, 1)

EXTRA_ZH = u'''      "login.guest": "未登录（会话内有效）",
      "login.send": "获取验证码", "login.code.label": "验证码", "login.code.ph2": "6 位数字",
      "login.sending": "正在发送…", "login.sent": "验证码已发到 {email}，收不到就看看垃圾箱",
      "login.sendFail": "验证码没发出去，过一会儿再点一次",
      "login.needCode": "先点「获取验证码」", "login.badCode": "验证码不对或已过期，可以重新获取",
      "login.checking": "正在校验…", "login.offline": "云端模块没加载成功，刷新页面试试",'''
OLD_GUEST_ZH = u'      "login.guest": "未登录（会话内有效）",'
must(src.count(OLD_GUEST_ZH) == 1, "login.guest zh")
src = src.replace(OLD_GUEST_ZH, EXTRA_ZH, 1)

EXTRA_EN = u'''      "login.guest": "Guest (this session only)",
      "login.send": "Send code", "login.code.label": "Code", "login.code.ph2": "6 digits",
      "login.sending": "Sending…", "login.sent": "Code sent to {email}; check spam if it is missing",
      "login.sendFail": "The code did not go out, try again in a moment",
      "login.needCode": "Tap \\"Send code\\" first", "login.badCode": "Wrong or expired code, request a new one",
      "login.checking": "Checking…", "login.offline": "Cloud module did not load, refresh the page",'''
OLD_GUEST_EN = u'      "login.guest": "Guest (this session only)",'
must(src.count(OLD_GUEST_EN) == 1, "login.guest en")
src = src.replace(OLD_GUEST_EN, EXTRA_EN, 1)

# 未登录文案：现在真的会同步，措辞跟着改
src = src.replace(u'"login.guest": "未登录（会话内有效）"', u'"login.guest": "未登录（偏好只在本会话有效）"', 1)
src = src.replace(u'"login.guest": "Guest (this session only)"', u'"login.guest": "Not signed in (preferences last this session only)"', 1)

# ---------- 6. addon：去掉同步码那节，接上云端 ----------
SPLIT = u"  /* ================= 3. 跨设备同步（同步链接 / 同步码） ================="
must(addon.count(SPLIT) == 1, "addon 分段锚点")
head = addon[:addon.index(SPLIT)]
newjs = head + cloudps + u"\n})();\n"

# 问答里的同步答案
OLD_KB_ZH = u"""        ['p', '登录框填邮箱即可，它在这台设备上记住常坐区域和预约称呼。公开演示版没有服务器，不会发验证邮件，也不校验密码。'],
        ['p', '要换设备，点登录面板里的「生成同步链接」，在另一台设备打开，邮箱、常坐区域、主题和语言会一起恢复；也可以复制同步码手动粘贴导入。'],
        ['p', '数据装在这段链接里，不经过服务器，不会自动实时同步。链接含邮箱，别公开转发。']"""
NEW_KB_ZH = u"""        ['p', '登录框填邮箱，点「获取验证码」，把邮件里的 6 位数字填进去。账号真的存在云端，新邮箱会自动注册。'],
        ['p', '登录后常坐区域和预约称呼存在云端，换手机用同一个邮箱登进来，设置自己回来，不用重配。'],
        ['p', '数据按账号隔离，别人登自己的账号看不到你的；退出登录会清掉这台机器上的记录。']"""
must(newjs.count(OLD_KB_ZH) == 1, "KB zh")
newjs = newjs.replace(OLD_KB_ZH, NEW_KB_ZH, 1)

OLD_KB_EN = u"""        ['p', 'Enter an email to keep your usual area and reservation name on this device. This public demo has no server: no verification email, no password check.'],
        ['p', 'To move to another device, tap "Make sync link" in the sign-in panel and open it there; email, usual area, theme and language are restored. You can also copy a sync code and paste it manually.'],
        ['p', 'The data sits inside the link, never touches a server, and does not sync live. The link contains your email, so do not share it publicly.']"""
NEW_KB_EN = u"""        ['p', 'Enter an email, tap "Send code", then type the six digits from the mail. The account lives in the cloud and a new address registers itself.'],
        ['p', 'Your usual area and reservation name are stored in the cloud, so signing in with the same email on another phone brings them back.'],
        ['p', 'Each account only reaches its own row, and signing out clears the copy on this device.']"""
must(newjs.count(OLD_KB_EN) == 1, "KB en")
newjs = newjs.replace(OLD_KB_EN, NEW_KB_EN, 1)

OLD_DARK_ZH = u"['p', '选择保存在这台设备的浏览器里，刷新和下次打开都还在；生成同步链接时也会一起带到另一台设备。']"
NEW_DARK_ZH = u"['p', '选择保存在这台设备的浏览器里，刷新和下次打开都还在。']"
must(newjs.count(OLD_DARK_ZH) == 1, "深色 zh")
newjs = newjs.replace(OLD_DARK_ZH, NEW_DARK_ZH, 1)

OLD_DARK_EN = u"['p', 'The choice is saved in this browser and survives reloads; a sync link carries it to another device too.']"
NEW_DARK_EN = u"['p', 'The choice is saved in this browser and survives reloads.']"
must(newjs.count(OLD_DARK_EN) == 1, "深色 en")
newjs = newjs.replace(OLD_DARK_EN, NEW_DARK_EN, 1)

OLD_USE = u"'顶栏「☾ 夜间」切深色，「EN」切英文；登录邮箱后能记住偏好并生成同步链接。'"
NEW_USE = u"'顶栏「☾ 夜间」切深色，「EN」切英文；邮箱登录后常坐区域存云端，换设备能拿回来。'"
must(newjs.count(OLD_USE) == 1, "用法 zh")
newjs = newjs.replace(OLD_USE, NEW_USE, 1)

# addon 自己的词条表也要有这几条，否则 st() 找不到会直接把 key 显示出来
WZ = u"      'theme.on': '已切到夜间', 'theme.off': '已切到日间',"
WZ_NEW = WZ + u"""
      'login.bad': '请填有效的邮箱地址，例如 name@example.com',
      'login.send': '获取验证码', 'login.sending': '正在发送…',
      'login.sent': '验证码已发到 {email}，收不到就看看垃圾箱',
      'login.sendFail': '验证码没发出去，过一会儿再点一次',
      'login.needCode': '先点「获取验证码」', 'login.badCode': '验证码不对或已过期，可以重新获取',
      'login.offline': '云端模块没加载成功，刷新页面试试',"""
must(newjs.count(WZ) == 1, "W.zh 锚点")
newjs = newjs.replace(WZ, WZ_NEW, 1)

WE = u"      'theme.on': 'Night mode on', 'theme.off': 'Day mode on',"
WE_NEW = WE + u"""
      'login.bad': 'Enter a valid email address, e.g. name@example.com',
      'login.send': 'Send code', 'login.sending': 'Sending…',
      'login.sent': 'Code sent to {email}; check spam if it is missing',
      'login.sendFail': 'The code did not go out, try again in a moment',
      'login.needCode': 'Tap \\"Send code\\" first', 'login.badCode': 'Wrong or expired code, request a new one',
      'login.offline': 'Cloud module did not load, refresh the page',"""
must(newjs.count(WE) == 1, "W.en 锚点")
newjs = newjs.replace(WE, WE_NEW, 1)

must("bootSyncUrl" not in newjs, "同步码残留")
must("syncRefresh" not in newjs, "syncRefresh 残留")

# 同步码那一节整体下线，词条一并清掉，免得源码里留着对不上的文案
newjs = u"\n".join(l for l in newjs.split(u"\n") if not re.match(u"^\\s+'sync\\.[a-z]+':", l))
must("同步链接" not in newjs and "同步码" not in newjs, "同步词条清干净")

# ---------- 7. 换掉整段 addon 脚本 ----------
MK = u"<!-- v6-addon-marker: js -->"
i = src.index(MK)
j = src.index(u"</script>", i) + len(u"</script>")
src = src[:i] + u'<!-- v7-addon-marker: js -->\n<script src="cloud-sdk.js"></script>\n<script id="v7-addons">\n' + newjs + u"</script>" + src[j:]

# ---------- 8. 自检 + 落地 ----------
must(src.count("<style") == 1, "style 只有一处")
must(src.count(u"</script>") == src.count(u"<script"), "script 标签配对")
must(src.count(u'id="loginSend"') == 1, "发码按钮唯一")
must(src.count(u"window.SeatCloud") >= 4, "SeatCloud 出口")
must(u"seat-assist.app.workbuddy.host" in src, "endpoint 已写入")

if not os.path.isdir(OUT):
    os.makedirs(OUT)
io.open(os.path.join(OUT, "index.html"), "w", encoding="utf-8").write(src)

print("out:", os.path.join(OUT, "index.html"))
print("bytes:", len(src.encode("utf-8")))
print("scripts:", src.count(u"<script"))
for k in [u"获取验证码", u"login.code.label", u"SeatCloud", u"seat_prefs"]:
    print("  %-18s %d" % (k, src.count(k)))
for bad in [u"同步链接", u"同步码"]:
    print("  leftover %-10s %d" % (bad, src.count(bad)))
