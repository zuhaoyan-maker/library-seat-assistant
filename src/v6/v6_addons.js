/* ===== v6 addon: 夜间主题 / 离线问答小助手 / 跨设备同步 =====
   独立 IIFE，不改动原有作用域；新 UI 自带中英词条，避免被页面自动翻译层改写。 */
(function () {
  'use strict';

  var I = window.SEAT_I18N || null;
  function lang() { return I ? I.lang() : (localStorage.getItem('seat_lang') === 'en' ? 'en' : 'zh'); }

  var W = {
    zh: {
      'theme.toNight': '☾ 夜间', 'theme.toDay': '☀ 日间',
      'theme.on': '已切到夜间', 'theme.off': '已切到日间',
      'qa.fab': '问答', 'qa.title': '问小助手', 'qa.tag': '离线运行，只读本页数据',
      'qa.ph': '问一句：这个站怎么用？', 'qa.send': '问', 'qa.clear': '清空',
      'qa.welcome': '关于这个座位演示页，我能回答数据从哪来、覆盖哪些座位、颜色代表什么、登录与同步、隐私和反馈。答案全部取自本页已有的信息，不会联网，也不会编造。',
      'qa.fallback': '这个问法我还没收录。目前能确定回答的范围列在下面，换个说法再试一次。',
      'qa.try': '可以试试这些问题：',
      'qa.p1': '这个站怎么用', 'qa.p2': '数据是从哪来的', 'qa.p3': '座位颜色代表什么',
      'qa.p4': 'A 区和 B 区怎么排', 'qa.p5': '覆盖哪些地方', 'qa.p6': '登录后能同步吗',
      'sync.title': '跨设备同步',
      'sync.hint': '换设备时点「生成同步链接」，在另一台设备打开，邮箱、常坐区域、主题和语言会一起带过去。数据装在这段链接里，不经过服务器，也不会自动实时同步。链接含你的邮箱，别公开转发。',
      'sync.link': '生成同步链接', 'sync.code': '生成同步码',
      'sync.paste': '粘贴同步码或链接', 'sync.paste.ph': '把另一台设备上的码粘到这里',
      'sync.import': '导入并恢复', 'sync.needLogin': '在上面填邮箱登录后，才能生成同步内容。',
      'sync.copied': '已复制，到另一台设备打开或粘贴即可。',
      'sync.gen': '已生成，可全选复制：', 'sync.empty': '把同步码或链接粘贴进来。',
      'sync.bad': '这段码读不出来，检查有没有复制完整。',
      'sync.ok': '已恢复 {email} 的设置，页面正在刷新。',
      'sync.who': '当前同步身份：{email}',
      'sync.guest': '未登录时只能导入，登录后才能生成同步内容。',
    },
    en: {
      'theme.toNight': '☾ Night', 'theme.toDay': '☀ Day',
      'theme.on': 'Night mode on', 'theme.off': 'Day mode on',
      'qa.fab': 'Q&A', 'qa.title': 'Ask the assistant', 'qa.tag': 'Offline, reads this page only',
      'qa.ph': 'Ask: how do I use this site?', 'qa.send': 'Ask', 'qa.clear': 'Clear',
      'qa.welcome': 'I can answer questions about this seat demo: where the data comes from, which seats it covers, what the colours mean, sign-in and sync, privacy and feedback. Every answer comes from data already on this page. No network calls, no guessing.',
      'qa.fallback': 'I do not have that question yet. Here is what I can answer for sure, try another phrasing.',
      'qa.try': 'Try one of these:',
      'qa.p1': 'How do I use this site', 'qa.p2': 'Where does the data come from',
      'qa.p3': 'What do the seat colours mean', 'qa.p4': 'How are areas A and B laid out',
      'qa.p5': 'Which places does it cover', 'qa.p6': 'Does sign-in sync across devices',
      'sync.title': 'Sync to another device',
      'sync.hint': 'Tap "Make sync link" and open it on another device to carry over your email, preferred area, theme and language. The data sits inside the link itself, never touches a server, and does not sync live. The link contains your email, so do not share it publicly.',
      'sync.link': 'Make sync link', 'sync.code': 'Make sync code',
      'sync.paste': 'Paste a sync code or link', 'sync.paste.ph': 'Paste the code from your other device',
      'sync.import': 'Import & restore', 'sync.needLogin': 'Sign in with your email above first, then make a sync link.',
      'sync.copied': 'Copied. Open or paste it on your other device.',
      'sync.gen': 'Generated, select and copy:', 'sync.empty': 'Paste a sync code or link first.',
      'sync.bad': 'Could not read that code, check that you copied all of it.',
      'sync.ok': 'Restored settings for {email}, reloading.',
      'sync.who': 'Sync identity: {email}',
      'sync.guest': 'Guests can import a code; sign in to generate one.',
    }
  };
  function st(k, v) {
    var d = W[lang()] || W.zh, s = d[k] !== undefined ? d[k] : (W.zh[k] !== undefined ? W.zh[k] : k);
    if (v) Object.keys(v).forEach(function (x) { s = s.split('{' + x + '}').join(String(v[x])); });
    return s;
  }
  function $(s) { return document.querySelector(s); }
  function applySt(root) {
    (root || document).querySelectorAll('[data-st]').forEach(function (el) {
      el.textContent = st(el.dataset.st);
    });
    (root || document).querySelectorAll('[data-st-ph]').forEach(function (el) {
      el.placeholder = st(el.dataset.stPh);
    });
  }
  function toast(msg) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = msg; el.className = 'toast show ok';
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.className = 'toast'; }, 3000);
  }
  async function copyText(s) {
    try { await navigator.clipboard.writeText(s); return true; }
    catch (e) {
      var ta = document.createElement('textarea');
      ta.value = s; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch (e2) {}
      ta.remove(); return true;
    }
  }

  /* ================= 1. 夜间主题 ================= */
  var THEME_KEY = 'seat_theme';
  function theme() { return document.documentElement.getAttribute('data-theme') === 'night' ? 'night' : 'day'; }
  function applyTheme(v, quiet) {
    var val = v === 'night' ? 'night' : 'day';
    document.documentElement.setAttribute('data-theme', val);
    try { localStorage.setItem(THEME_KEY, val); } catch (e) {}
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', val === 'night' ? '#0f1622' : '#f8fafc');
    var b = $('#btnTheme');
    if (b) { b.textContent = st(val === 'night' ? 'theme.toDay' : 'theme.toNight'); b.title = st(val === 'night' ? 'theme.toDay' : 'theme.toNight'); }
    if (!quiet) toast(st(val === 'night' ? 'theme.on' : 'theme.off'));
  }
  (function bootTheme() {
    var saved = 'day';
    try { saved = localStorage.getItem(THEME_KEY) || 'day'; } catch (e) {}
    applyTheme(saved, true);
    var bar = document.querySelector('.top-tools');
    if (bar && !$('#btnTheme')) {
      var b = document.createElement('button');
      b.className = 'tbtn'; b.id = 'btnTheme'; b.setAttribute('data-noi18n', '');
      b.onclick = function () { applyTheme(theme() === 'night' ? 'day' : 'night'); };
      var langBtn = $('#btnLang');
      if (langBtn && langBtn.parentNode === bar) bar.insertBefore(b, langBtn.nextSibling);
      else bar.appendChild(b);
      b.textContent = st(saved === 'night' ? 'theme.toDay' : 'theme.toNight');
    }
  })();

  /* ================= 2. 离线问答小助手 =================
     知识库条目全部取自本页已有事实，不联网、不编造。 */
  var KB = [
    { re: /怎么用|如何使用|怎样用|使用说明|帮助|功能|how do i use|how to use|help|features|what can (it|this) do/i,
      zh: { t: '这个站怎么用', b: [
        ['p', '扫二维码或打开公开网址就能用，不用装 App，也不用连校园网。页面上方显示 15 个座位的当前状态。'],
        ['list', ['点任意座位，可以提交人工纠错或预约（预约只在页面上标记 10 分钟，不会锁住椅子）。', '「工具」里能选常坐区域、切中英文、上传录像、提交意见反馈。', '「录像分析」打开分析页，看这段录像里各区域什么时候空着。', '顶栏「☾ 夜间」切深色，「EN」切英文；登录邮箱后能记住偏好并生成同步链接。']]
      ]},
      en: { t: 'How to use this site', b: [
        ['p', 'Open the public URL or scan the QR code. No app and no campus network needed. The page shows the current state of 15 seats.'],
        ['list', ['Tap any seat to submit a manual correction or a reservation (the reservation only marks the page for 10 minutes, it cannot lock the chair).', 'Under Tools you can pick a usual area, switch language, upload a clip and send feedback.', 'The Analysis link opens a page showing when each area was free during the clip.', 'Use the theme button for dark mode and EN for English. Signing in with an email keeps your preferences and lets you make a sync link.']]
      ]} },
    { re: /数据.*(哪|来自|来源|怎么)|录像|视频|实时|摄像头|离线|快照|where.*data|data.*from|video|recording|live|camera|offline|snapshot|real.?time/i,
      zh: { t: '数据是从哪来的', b: [
        ['p', '公开演示版内置的是 2026-12-05 录的一段约 4 分钟自习室视频（960×544、25 fps）的离线分析结果。开头座位基本空着，72–199 秒陆续有人进来，活动集中在 C3/C4/A2，片尾又空了。'],
        ['p', '页面没有连接实时摄像头，也不会自动打开本机摄像头。要跑实时检测，得在本机启动系统并接入摄像头。']
      ]},
      en: { t: 'Where the data comes from', b: [
        ['p', 'This public demo embeds the offline analysis of one ~4-minute study-room clip recorded on 5 Dec 2026 (960x544, 25 fps). Seats start empty, people arrive around 72-199 s, mostly at C3/C4/A2, and the room empties again at the end.'],
        ['p', 'No live camera is connected and the page never opens your camera automatically. Real-time detection needs the system running locally with a camera attached.']
      ]} },
    { re: /颜色|状态|绿|红|蓝|黄|灰|空位|占用|暂离|未知|预约.*意思|colou?r|state|status|green|red|blue|yellow|grey|gray|free|occupied|away|unknown/i,
      zh: { t: '座位颜色代表什么', b: [
        ['kv', [['绿色（空闲）', '现在没人，可以直接坐'], ['蓝色（预约）', '页面上被标记预约，10 分钟后自动释放'], ['红色（在用）', '检测到有人坐着'], ['黄色（暂离）', '座位上有物品，人暂时离开'], ['灰色斜纹（未知）', '这一刻拿不到判断']]],
        ['p', '统计条上的五个数字分别对应这五种状态。']
      ]},
      en: { t: 'What the seat colours mean', b: [
        ['kv', [['Green (free)', 'Nobody there, you can sit'], ['Blue (reserved)', 'Marked on the page, releases after 10 minutes'], ['Red (in use)', 'Someone is detected sitting'], ['Yellow (away)', 'Belongings on the seat, person stepped out'], ['Grey stripes (unknown)', 'No reading available at this moment']]],
        ['p', 'The five numbers in the stats bar map to these five states.']
      ]} },
    { re: /A\s*区|B\s*区|隔断|布局|怎么排|多少个座位|15|area a|area b|booth|layout|how many seats|arrange/i,
      zh: { t: 'A 区和 B 区怎么排', b: [
        ['p', '一共 15 个座位，排成上下两排，手机和电脑看到的排布一致。'],
        ['kv', [['上排隔断位', 'C1–C7，共 7 个，横着排一行'], ['下排左侧 A 桌', 'A1–A4，2×2'], ['下排右侧 B 桌', 'B1–B4，2×2，与 A 桌同排并列']]],
        ['p', 'A 桌在左下、B 桌在右下，两者不会上下堆叠。']
      ]},
      en: { t: 'How areas A and B are laid out', b: [
        ['p', 'There are 15 seats in two rows, and phones and desktops show the same layout.'],
        ['kv', [['Top row booths', 'C1-C7, seven seats in one line'], ['Bottom left: Table A', 'A1-A4, a 2x2 block'], ['Bottom right: Table B', 'B1-B4, a 2x2 block beside Table A']]],
        ['p', 'Table A sits bottom-left and Table B bottom-right; they never stack vertically.']
      ]} },
    { re: /覆盖|范围|哪些地方|祥波|图书馆|整座|一楼|1\s*楼|scope|cover|which places|shaw|library|whole|first floor/i,
      zh: { t: '覆盖哪些地方', b: [
        ['p', '名为 library，实际只覆盖祥波书院 D 栋 1 楼的一间自习室，共 15 个座位。'],
        ['p', '这间房的情况不能代表整座图书馆，也不要把它当作全校座位数据。']
      ]},
      en: { t: 'Which places it covers', b: [
        ['p', 'Despite the name "library", it covers one study room on the 1st floor of Block D, Shaw College, with 15 seats.'],
        ['p', 'That room does not represent the whole library, so do not read it as campus-wide seat data.']
      ]} },
    { re: /录像分析|分析页|时间线|空位曲线|打不开|网址|链接|analysis|timeline|curve|link|url|open/i,
      zh: { t: '录像分析页', b: [
        ['p', '顶栏「录像分析」和「上传录像」都指向完整网址 zuhaoyan-maker.github.io/library-seat-assistant/analysis.html，单独转发主页时也能打开。'],
        ['p', '分析页里能看各区域的时间线、空位变化和脱敏帧，用来和原始录像对照。分析脚本和页面由队友完成。']
      ]},
      en: { t: 'The analysis page', b: [
        ['p', 'Both "Analysis" and "Upload" in the top bar point to the full URL zuhaoyan-maker.github.io/library-seat-assistant/analysis.html, so the link still works when the homepage is shared on its own.'],
        ['p', 'That page shows per-area timelines, free-seat curves and blurred frames for checking against the original clip. The analysis script and page were built by my teammate.']
      ]} },
    { re: /登录|同步|换设备|另一台|清缓存|验证码|服务器|sign.?in|login|sync|another device|other device|verification|server|password/i,
      zh: { t: '登录后能同步吗', b: [
        ['p', '登录框填邮箱即可，它在这台设备上记住常坐区域和预约称呼。公开演示版没有服务器，不会发验证邮件，也不校验密码。'],
        ['p', '要换设备，点登录面板里的「生成同步链接」，在另一台设备打开，邮箱、常坐区域、主题和语言会一起恢复；也可以复制同步码手动粘贴导入。'],
        ['p', '数据装在这段链接里，不经过服务器，不会自动实时同步。链接含邮箱，别公开转发。']
      ]},
      en: { t: 'Does sign-in sync across devices', b: [
        ['p', 'Enter an email to keep your usual area and reservation name on this device. This public demo has no server: no verification email, no password check.'],
        ['p', 'To move to another device, tap "Make sync link" in the sign-in panel and open it there; email, usual area, theme and language are restored. You can also copy a sync code and paste it manually.'],
        ['p', 'The data sits inside the link, never touches a server, and does not sync live. The link contains your email, so do not share it publicly.']
      ]} },
    { re: /深色|夜间|日间|主题|dark|night|day mode|theme|light mode/i,
      zh: { t: '深色模式', b: [
        ['p', '顶栏「☾ 夜间 / ☀ 日间」可以完整切换配色，座位状态色、卡片、抽屉、表单和提示条都会跟着变。'],
        ['p', '选择保存在这台设备的浏览器里，刷新和下次打开都还在；生成同步链接时也会一起带到另一台设备。']
      ]},
      en: { t: 'Dark mode', b: [
        ['p', 'The top-bar theme button switches the full colour set: seat states, cards, drawers, forms and banners all follow.'],
        ['p', 'The choice is saved in this browser and survives reloads; a sync link carries it to another device too.']
      ]} },
    { re: /英文|中文|语言|切换语言|english|chinese|language|en\b/i,
      zh: { t: '中英文切换', b: [
        ['p', '顶栏「EN」切到英文，「中文」切回中文；工具抽屉的偏好页里也有同一个开关。'],
        ['p', '语言选择会保存在浏览器里，切换时页面重载一次，把动态生成的文案也一起换掉。']
      ]},
      en: { t: 'Switching language', b: [
        ['p', 'Use EN in the top bar for English and the same button to switch back; the Area tab in Tools has the same control.'],
        ['p', 'The choice is saved in the browser. Switching reloads the page so dynamically generated text changes as well.']
      ]} },
    { re: /隐私|人脸|上传|保存|识别|脱敏|privacy|face|recognition|anonymous|anonym|blur/i,
      zh: { t: '隐私说明', b: [
        ['p', '页面写明：系统只判断座位有没有人，画面在设备本地处理，不上传、不保存、不识别人脸；现场摄像头只对着桌面和椅面。'],
        ['p', '这段话说的是处理规则。代码层面没有额外做人脸模糊或技术匿名化，两者不能划等号。']
      ]},
      en: { t: 'Privacy notice', b: [
        ['p', 'The page states that the system only reports whether a seat is taken, frames are processed on the device, never uploaded or saved, and no face recognition is used. A camera on site points at desks and chairs only.'],
        ['p', 'That describes the processing rules. No extra face blurring or technical anonymisation is implemented in code, so the two are not equivalent.']
      ]} },
    { re: /反馈|意见|邮箱|formsubmit|联系|feedback|contact|email|report a bug/i,
      zh: { t: '意见反馈', b: [
        ['p', '右下角「✎」或工具抽屉的反馈页可以提交意见，经 FormSubmit 转发到 126091027@link.cuhk.edu.cn。'],
        ['p', '只有表单服务返回成功，页面才显示已发送；网络不通时反馈只暂存在你本机，可以重发或导出，不会假装送达。']
      ]},
      en: { t: 'Feedback', b: [
        ['p', 'The pencil button at bottom right, or the Feedback tab in Tools, sends a message through FormSubmit to 126091027@link.cuhk.edu.cn.'],
        ['p', 'The page only shows success when the form service confirms it. If the network fails, the message stays on your device and can be resent or exported; it never pretends to be delivered.']
      ]} },
    { re: /二维码|扫码|手机|微信|qr|scan|phone|wechat|mobile/i,
      zh: { t: '二维码和手机端', b: [
        ['p', '二维码指向固定的公开网址 zuhaoyan-maker.github.io/library-seat-assistant/，什么时候扫都能打开这个界面，二维码图片一直没有改过。'],
        ['p', '手机端按 390px 宽排版，A 桌和 B 桌同排并列；人工纠错和预约用页面内输入框，不依赖浏览器弹窗，微信内置浏览器里也能操作。']
      ]},
      en: { t: 'QR code and mobile', b: [
        ['p', 'The QR code points to the fixed public URL zuhaoyan-maker.github.io/library-seat-assistant/ and opens this same page whenever it is scanned. The image itself was never changed.'],
        ['p', 'The mobile layout is built for a 390px viewport with Tables A and B side by side. Corrections and reservations use in-page inputs instead of browser pop-ups, so they work inside the WeChat browser.']
      ]} },
  ];
  var PRESET = ['qa.p1', 'qa.p2', 'qa.p3', 'qa.p4', 'qa.p5', 'qa.p6'];

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function renderAnswer(ans) {
    var h = '<span class="qt">' + esc(ans.t) + '</span>';
    ans.b.forEach(function (blk) {
      if (blk[0] === 'p') h += '<div>' + esc(blk[1]) + '</div>';
      else if (blk[0] === 'list') h += '<ul>' + blk[1].map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
      else if (blk[0] === 'kv') h += '<ul>' + blk[1].map(function (x) { return '<li><b>' + esc(x[0]) + '</b>：' + esc(x[1]) + '</li>'; }).join('') + '</ul>';
    });
    return h;
  }
  function ask(q) {
    var hit = null;
    for (var i = 0; i < KB.length; i++) if (KB[i].re.test(q)) { hit = KB[i]; break; }
    if (hit) return { t: hit[lang()].t, b: hit[lang()].b };
    var blocks = [['p', st('qa.fallback')], ['p', st('qa.try')],
      ['list', PRESET.map(function (k) { return st(k); })]];
    return { t: st('qa.title'), b: blocks };
  }
  function pushMsg(cls, html) {
    var box = $('#qaMsgs'); if (!box) return;
    var d = document.createElement('div');
    d.className = 'qa-msg ' + cls; d.setAttribute('data-noi18n', '');
    d.innerHTML = html; box.appendChild(d);
    box.scrollTop = box.scrollHeight;
  }
  function qaSend(text) {
    var q = String(text || '').trim();
    if (!q) return;
    pushMsg('me', esc(q));
    var input = $('#qaInput'); if (input) input.value = '';
    setTimeout(function () { pushMsg('bot', renderAnswer(ask(q))); }, 90);
  }
  function renderChips() {
    var box = $('#qaChips'); if (!box) return;
    box.innerHTML = '';
    PRESET.forEach(function (k) {
      var b = document.createElement('button');
      b.className = 'qa-chip'; b.type = 'button'; b.setAttribute('data-noi18n', '');
      b.textContent = st(k); b.onclick = function () { qaSend(st(k)); };
      box.appendChild(b);
    });
  }
  function qaRefresh() {
    applySt($('#qaPanel'));
    var tag = $('#qaTag'); if (tag) tag.textContent = st('qa.tag');
    var ph = $('#qaInput'); if (ph) ph.placeholder = st('qa.ph');
    renderChips();
  }
  (function bootQa() {
    var fab = document.createElement('button');
    fab.className = 'qa-fab'; fab.id = 'qaFab'; fab.type = 'button';
    fab.setAttribute('data-noi18n', ''); fab.textContent = st('qa.fab');
    fab.title = st('qa.title');
    document.body.appendChild(fab);

    var p = document.createElement('div');
    p.className = 'qa-panel hidden'; p.id = 'qaPanel';
    p.setAttribute('data-noi18n', '');
    p.innerHTML =
      '<div class="qa-head"><div><b data-st="qa.title"></b><span class="qa-tag" id="qaTag"></span></div>' +
      '<button class="qa-x" id="qaX" type="button" aria-label="close">×</button></div>' +
      '<div class="qa-msgs" id="qaMsgs"></div>' +
      '<div class="qa-chips" id="qaChips"></div>' +
      '<div class="qa-foot"><input class="qa-input" id="qaInput" autocomplete="off">' +
      '<button class="qa-clear" id="qaClear" type="button" data-st="qa.clear"></button>' +
      '<button class="qa-send" id="qaSend" type="button" data-st="qa.send"></button></div>';
    document.body.appendChild(p);

    fab.onclick = function () {
      var show = p.classList.toggle('hidden') === false;
      if (show && !$('#qaMsgs').children.length) {
        pushMsg('bot', esc(st('qa.welcome')));
      }
      qaRefresh();
    };
    $('#qaX').onclick = function () { p.classList.add('hidden'); };
    $('#qaSend').onclick = function () { qaSend($('#qaInput').value); };
    $('#qaInput').onkeydown = function (e) { if (e.key === 'Enter') qaSend(this.value); };
    $('#qaClear').onclick = function () { var b = $('#qaMsgs'); if (b) b.innerHTML = ''; pushMsg('bot', esc(st('qa.welcome'))); };
    qaRefresh();
  })();

  /* 文件选择：原生 input 的「选择文件 / 未选择任何文件」由浏览器语言决定，
     改成自定义 label，文案走页面词典，选中后显示文件名 */
  (function bootFilePick() {
    var inp = document.getElementById('videoFile');
    var nm = document.getElementById('videoFileName');
    if (!inp || !nm) return;
    function show() {
      var f = inp.files && inp.files[0];
      nm.textContent = f ? f.name : (I && I.t ? I.t('src.upload.none') : '');
    }
    inp.addEventListener('change', show);
    show();
  })();

  /* ================= 3. 跨设备同步（同步链接 / 同步码） =================
     静态站没有服务端，把状态打包进一段 base64 码，另一台设备打开链接或粘贴即可恢复。 */
  function b64encode(s) {
    var bytes = new TextEncoder().encode(s), bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64decode(s) {
    s = s.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = atob(s), arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(arr);
  }
  function acct() {
    try { return JSON.parse(localStorage.getItem('seat_account') || '{}') || {}; }
    catch (e) { return {}; }
  }
  function syncPack() {
    var a = acct();
    return {
      v: 1, e: a.email || '', n: a.name || '',
      l: (function () { try { return localStorage.getItem('seat_lang') === 'en' ? 'en' : 'zh'; } catch (e) { return 'zh'; } })(),
      t: theme(),
      p: (function () { try { return localStorage.getItem('seat_pref') || sessionStorage.getItem('seat_pref') || ''; } catch (e) { return ''; } })(),
      nm: (function () { try { return localStorage.getItem('seat_name') || ''; } catch (e) { return ''; } })(),
      ts: Date.now()
    };
  }
  function syncApply(d) {
    if (!d || d.v !== 1 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.e || '')) return null;
    try {
      localStorage.setItem('seat_account', JSON.stringify({ email: d.e, name: d.n || d.e.split('@')[0], ts: Date.now() }));
      localStorage.setItem('seat_lang', d.l === 'en' ? 'en' : 'zh');
      localStorage.setItem('seat_theme', d.t === 'night' ? 'night' : 'day');
      if (d.p) localStorage.setItem('seat_pref', d.p);
      if (d.nm) localStorage.setItem('seat_name', d.nm);
    } catch (e) { return null; }
    return d.e;
  }
  function readSyncParam() {
    var m = location.hash.match(/[#&]sync=([^&]+)/);
    return m ? m[1] : '';
  }
  function bootSyncUrl() {
    var code = readSyncParam();
    if (!code) return;
    /* reload 后 hash 若仍在，靠这个标记避免反复刷新 */
    var guard = 'seat_sync_handled';
    try { if (sessionStorage.getItem(guard) === code) return; sessionStorage.setItem(guard, code); } catch (e) {}
    var email = null;
    try { email = syncApply(JSON.parse(b64decode(code))); } catch (e) {}
    try { sessionStorage.setItem('seat_sync_notice', email ? st('sync.ok', { email: email }) : st('sync.bad')); } catch (e) {}
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { location.hash = ''; }
    location.reload();
  }
  function syncRefresh() {
    applySt($('#syncBox'));
    var who = $('#syncWho'), a = acct();
    if (who) who.textContent = a.email ? st('sync.who', { email: a.email }) : st('sync.guest');
  }
  (function bootSync() {
    var box = $('#loginSheet .sheet-box');
    if (!box) return;
    var d = document.createElement('div');
    d.className = 'sync-box'; d.id = 'syncBox'; d.setAttribute('data-noi18n', '');
    d.innerHTML =
      '<h4 data-st="sync.title"></h4>' +
      '<p class="hint" data-st="sync.hint"></p>' +
      '<p class="status" id="syncWho"></p>' +
      '<div class="row2"><button class="btn small-btn" id="syncLink" type="button" data-st="sync.link"></button>' +
      '<button class="btn small-btn" id="syncCode" type="button" data-st="sync.code"></button></div>' +
      '<div class="sync-code hidden" id="syncOut"></div>' +
      '<div class="fld" style="margin-top:9px"><label data-st="sync.paste"></label>' +
      '<input id="syncIn" data-st-ph="sync.paste.ph" autocomplete="off"></div>' +
      '<button class="btn ok" id="syncImport" type="button" data-st="sync.import"></button>' +
      '<p class="status" id="syncStatus"></p>';
    var close = $('#loginClose');
    if (close && close.parentNode === box) box.insertBefore(d, close);
    else box.appendChild(d);

    function generated(withUrl) {
      var a = acct();
      if (!a.email) { $('#syncStatus').textContent = st('sync.needLogin'); return; }
      var SITE = /^https?:/.test(location.protocol)
        ? location.href.split('#')[0].split('?')[0]
        : 'https://zuhaoyan-maker.github.io/library-seat-assistant/';
      var code = b64encode(JSON.stringify(syncPack()));
      var val = withUrl ? (SITE + '#sync=' + code) : code;
      var out = $('#syncOut');
      out.classList.remove('hidden');
      out.textContent = val;
      $('#syncIn').value = val;
      copyText(val).then(function () {
        $('#syncStatus').textContent = st('sync.copied');
        toast(st('sync.copied'));
      });
    }
    $('#syncLink').onclick = function () { generated(true); };
    $('#syncCode').onclick = function () { generated(false); };
    $('#syncImport').onclick = function () {
      var raw = ($('#syncIn').value || '').trim();
      if (!raw) { $('#syncStatus').textContent = st('sync.empty'); return; }
      var m = raw.match(/#sync=([^&\s]+)/);
      var code = m ? m[1] : raw.replace(/\s/g, '');
      var email = null;
      try { email = syncApply(JSON.parse(b64decode(code))); } catch (e) {}
      if (!email) { $('#syncStatus').textContent = st('sync.bad'); return; }
      try { sessionStorage.setItem('seat_sync_notice', st('sync.ok', { email: email })); } catch (e) {}
      location.reload();
    };
    syncRefresh();

    var notice = null;
    try { notice = sessionStorage.getItem('seat_sync_notice'); sessionStorage.removeItem('seat_sync_notice'); } catch (e) {}
    if (notice) setTimeout(function () { toast(notice); }, 400);

    /* 语言切换会重载页面，登录/登出后只需刷新同步区文案 */
    document.addEventListener('click', function (e) {
      var id = e.target && e.target.id;
      if (id === 'loginSubmit' || id === 'loginOut' || id === 'btnLogin' || id === 'btnLogin2') {
        syncRefresh();
      }
    });
  })();

  /* 页面重载后按新语言刷新一次新 UI 的文案 */
  window.addEventListener('pageshow', function () {
    applySt(document);
    qaRefresh();
    syncRefresh();
  });
  bootSyncUrl();
})();
