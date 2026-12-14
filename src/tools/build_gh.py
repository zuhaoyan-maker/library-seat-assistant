# -*- coding: utf-8 -*-
"""从 index-v6.html 生成 GitHub Pages 版：只订正版本行文案，其余逐字保留。"""
import io, os, sys
sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
src = io.open(os.path.join(ROOT, "index-v6.html"), encoding="utf-8").read()

PATCHES = [
    (u'公开演示版 v5 · 数据内置在页面里，打开就能用 · 代码仓库：',
     u'公开演示版 v6 · 夜间主题 / 离线问答 / 跨设备同步 · 数据内置在页面里 · 代码仓库：', 2),
    (u'"pubnote.text": "Public demo v5 · data is built into the page, open and use · Repo:"',
     u'"pubnote.text": "Public demo v6 · night mode / offline Q&A / cross-device sync · built-in data · Repo:"', 1),
    (u'"header.sub": "Public demo · offline data"',
     u'"header.sub": "Public demo v6 · night mode / offline Q&A / cross-device sync · built-in data"', 1),
]
for a, b, n in PATCHES:
    assert src.count(a) == n, "anchor count %d (want %d) for %s" % (src.count(a), n, a[:50])
    src = src.replace(a, b, n)

dst = os.path.join(ROOT, "index-v6-gh.html")
io.open(dst, "w", encoding="utf-8", newline="").write(src)
print("out:", dst)
print("bytes:", len(src.encode("utf-8")))
