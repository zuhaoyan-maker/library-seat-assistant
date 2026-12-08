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
