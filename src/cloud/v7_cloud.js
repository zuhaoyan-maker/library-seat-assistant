  /* ================= 3. 云端账号：邮箱验证码登录 + 偏好同步 =================
     登录、发码、存偏好都走 WorkBuddy 云服务；换设备登同一个邮箱即恢复。 */
  var CFG = {
    endpoint: 'https://seat-assist.app.workbuddy.host',
    oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
    publishableKey: 'wbpk_MraPrKeo7jiMTc3fk73hOS_kk10ahcUCdl6Lns0ct09zfrOpLZvGWiN'
  };
  var cloud = null, pending = null, me = null, pushTimer = null, tick = null;
  var applying = false, lastPull = 0;

  function cinit() {
    if (cloud) return cloud;
    if (!window.WorkBuddyCloud || !window.WorkBuddyCloud.createWorkBuddyCloud) return null;
    cloud = window.WorkBuddyCloud.createWorkBuddyCloud(CFG);
    return cloud;
  }
  function sendState(txt) {
    var el = document.getElementById('loginSendState');
    if (el) el.textContent = txt || '';
  }
  function signedIn() { try { return !!localStorage.getItem('seat_account'); } catch (e) { return false; } }
  function prefStr() {
    try {
      var v = localStorage.getItem('seat_pref') || sessionStorage.getItem('seat_pref');
      if (!v) return '';
      var arr = JSON.parse(v);
      return Array.isArray(arr) ? arr.join(',') : '';
    } catch (e) { return ''; }
  }
  function nickStr() {
    try {
      var v = localStorage.getItem('seat_name');
      return v ? String(JSON.parse(v)) : '';
    } catch (e) { return ''; }
  }

  /* ---- 发验证码：一次点击对应一次请求，重发会替换旧的凭证 ---- */
  function sendCode() {
    var email = ((document.getElementById('loginName') || {}).value || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { sendState(st('login.bad')); return; }
    var c = cinit();
    if (!c) { sendState(st('login.offline')); return; }
    var btn = document.getElementById('loginSend');
    if (btn) btn.disabled = true;
    sendState(st('login.sending'));
    c.auth.sendOtp({ email: email }).then(function (r) {
      if (r && r.error) {
        if (btn) btn.disabled = false;
        sendState(st('login.sendFail'));
        return;
      }
      var d = (r && r.data) || {};
      pending = { email: email, verificationId: d.verificationId, isExistingUser: !!d.isExistingUser };
      sendState(st('login.sent', { email: email }));
      var n = 60;
      clearInterval(tick);
      tick = setInterval(function () {
        n -= 1;
        if (!btn) { clearInterval(tick); return; }
        if (n <= 0) { clearInterval(tick); btn.disabled = false; btn.textContent = st('login.send'); return; }
        btn.textContent = n + 's';
      }, 1000);
    }).catch(function () {
      if (btn) btn.disabled = false;
      sendState(st('login.sendFail'));
    });
  }

  /* ---- 提交验证码：只校验，不再发码 ---- */
  function verify(email, code) {
    var c = cinit();
    if (!c) return Promise.resolve({ ok: false, msg: st('login.offline') });
    if (!pending || pending.email !== email) return Promise.resolve({ ok: false, msg: st('login.needCode') });
    return c.auth.verifyOtp({
      email: email,
      verificationId: pending.verificationId,
      isExistingUser: pending.isExistingUser,
      token: code
    }).then(function (r) {
      if (r && r.error) return { ok: false, msg: st('login.badCode') };
      var u = (r && r.data && r.data.user) || {};
      pending = null;
      me = u;
      var mail = u.email || email;
      return { ok: true, email: mail, name: u.name || mail.split('@')[0] };
    }).catch(function () { return { ok: false, msg: st('login.badCode') }; });
  }

  /* ---- 读云端偏好 ---- */
  function pull() {
    var c = cinit();
    if (!c || !signedIn()) return Promise.resolve(false);
    /* 本机还有没写出去的改动时先推再拉，避免被云端旧值盖掉 */
    if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; push(); }
    return c.database.from('seat_prefs').select('*').maybeSingle().then(function (r) {
      if (r && r.error) return false;
      var d = r && r.data;
      var pref = d && d.pref ? String(d.pref).split(',').filter(Boolean) : [];
      var nick = d && d.nick ? String(d.nick) : '';
      /* 没有行，或行在但两个字段都空：把本机设置回填，别让首次登录停在这里 */
      if (!d || (!pref.length && !nick)) { push(); return false; }
      var local = [];
      try { local = JSON.parse(localStorage.getItem('seat_pref') || '[]'); } catch (e) {}
      if (!Array.isArray(local)) local = [];
      var changed = pref.length !== local.length || pref.some(function (x, i) { return x !== local[i]; });
      applying = true;
      try {
        localStorage.setItem('seat_pref', JSON.stringify(pref));
        if (nick) localStorage.setItem('seat_name', JSON.stringify(nick));
      } catch (e) {}
      if (pref.length && changed && window.__seatApplyCloud) window.__seatApplyCloud(pref);
      applying = false;
      return true;
    }).catch(function () { applying = false; return false; });
  }

  /* ---- 写云端偏好：先看有没有行，再决定 update 还是 insert ---- */
  function push() {
    var c = cinit();
    if (!c || !signedIn()) return Promise.resolve(false);
    var payload = { pref: prefStr(), nick: nickStr() };
    return c.database.from('seat_prefs').select('id').maybeSingle().then(function (r) {
      var d = r && r.data;
      if (d && d.id) {
        return c.database.from('seat_prefs').update(payload).eq('id', d.id).select();
      }
      return c.database.from('seat_prefs').insert(payload).select();
    }).then(function (r) { return !(r && r.error); }).catch(function () { return false; });
  }
  function queuePush() {
    if (!signedIn() || applying) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(push, 700);
  }
  /* 切回前台或定时拉一次，已登录的设备不用手动刷新 */
  function pullThrottled(force) {
    if (!signedIn() || document.hidden) return;
    var now = Date.now();
    if (!force && now - lastPull < 3000) return;
    lastPull = now;
    pull();
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) pullThrottled(true); });
  setInterval(function () { pullThrottled(false); }, 5000);

  function logout() {
    pending = null;
    me = null;
    var c = cinit();
    if (c) { try { c.auth.signOut(); } catch (e) {} }
  }

  window.SeatCloud = { sendCode: sendCode, verify: verify, pull: pull, push: push, queuePush: queuePush, logout: logout };

  /* ---- 开机：恢复会话，顺手把云端偏好拉回来 ---- */
  (function bootCloud() {
    var btn = document.getElementById('loginSend');
    if (btn) btn.onclick = sendCode;
    var c = cinit();
    if (!c) { sendState(st('login.offline')); return; }
    c.auth.getSession().then(function (r) {
      var s = r && r.data;
      var u = (s && s.user) || null;
      if (!u || !u.email) return;
      me = u;
      if (!signedIn()) {
        try {
          localStorage.setItem('seat_account', JSON.stringify({ email: u.email, name: u.name || '', ts: Date.now() }));
        } catch (e) {}
        if (window.__seatRefreshAcct) window.__seatRefreshAcct();
      }
      pull();
    }).catch(function () {});
  })();

  /* 语言切换会重载页面，重载后把新 UI 的文案刷一遍 */
  window.addEventListener("pageshow", function () { applySt(document); qaRefresh(); });
