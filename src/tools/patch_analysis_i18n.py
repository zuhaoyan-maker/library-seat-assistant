# -*- coding: utf-8 -*-
"""录像分析页 EN 模式中文残留订正。

输入：工作区 analysis-fixed.html（队友原页面派生出的公开演示版）
输出：同文件 + public-site/dist/analysis.html（两份字节一致）
幂等：检测到 conclusions_en 就只做同步，不再替换。
"""
import io, os, re, json, sys, shutil
sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC = os.path.join(ROOT, "analysis-fixed.html")
DIST = os.path.join(ROOT, "public-site", "dist", "analysis.html")

EN_CONCL = [
    "People appear during 13-16 s, 25-41 s, 49-67 s and 72-199 s.",
    "Most used seats: A2 (52%), C4 (26%).",
    "Seats empty throughout: C1, C2, C5, C6, A1, A3, A4, B1, B3, B4; pick these to avoid people.",
    "Peak occupancy is around 102 s, with 3 seats taken at the same time.",
]

s = io.open(SRC, encoding="utf-8").read()

if '"conclusions_en"' not in s:
    # 1. 内嵌数据补一份英文结论（中文 conclusions 原样保留）
    m = re.search(r'(<script id="embedded" type="application/json">)([\s\S]*?)(</script>)', s)
    assert m, "embedded json not found"
    data = json.loads(m.group(2))
    assert len(data.get("conclusions", [])) == 4, "conclusions count"
    data["conclusions_en"] = EN_CONCL
    new_json = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    s = s[:m.start(2)] + new_json + s[m.end(2):]

    P = []
    def add(old, new, label):
        P.append((old, new, label))

    # 2. 站点导航两处中文进词典
    add('<div class="wrap"><div class="sitenav"><a href="./index.html">← 座位总览</a>'
        '<span class="sn">library-seat-assistant</span>'
        '<span class="sn-note">公开演示版 · 画面已脱敏</span></div>',
        '<div class="wrap"><div class="sitenav"><a href="./index.html" data-i18n="nav.back">← 座位总览</a>'
        '<span class="sn">library-seat-assistant</span>'
        '<span class="sn-note" data-i18n="nav.note">公开演示版 · 画面已脱敏</span></div>',
        "nav.i18n")

    add('      title:"自习室录像分析", lang:"English", theme:"深色",\n',
        '      title:"自习室录像分析", lang:"English", theme:"深色",\n'
        '      "nav.back":"← 座位总览", "nav.note":"公开演示版 · 画面已脱敏",\n',
        "dict.zh")

    add('      title:"Study Room Video Analysis", lang:"中文", theme:"Dark",\n',
        '      title:"Study Room Video Analysis", lang:"Chinese", theme:"Dark",\n'
        '      "nav.back":"← Seat overview", "nav.note":"Public demo · anonymised footage",\n',
        "dict.en")

    # 3. 切语言时补刷时间按钮与浏览器标题
    add('    renderMeta(); renderConcl(); renderChips(); renderPref();\n',
        '    document.title = (lang === "en")\n'
        '      ? "Video Analysis · library-seat-assistant" : "录像分析 · library-seat-assistant";\n'
        '    renderMeta(); renderConcl(); renderFrames(); renderChips(); renderPref();\n',
        "applyLang")

    # 4. 结论列表按语言取
    add('    var list = DATA.conclusions || [];\n',
        '    var list = (lang === "en" ? (DATA.conclusions_en || DATA.conclusions) : DATA.conclusions) || [];\n',
        "renderConcl")

    # 5. 本机上传新录像时同时生成中英两套结论，切语言才不会露中文标点
    add('''      var concl=[];
      concl.push(occ.length ? (lang==="en" ? "People present: " : "全片出现人影的时段：")+
        occ.slice(0,4).map(function(r){return fmt(r[0])+"–"+fmt(r[1]);}).join("、")+"." :
        (lang==="en" ? "No steady occupancy detected." : "全片没有稳定的座位占用信号。"));
      if(busy.length) concl.push((lang==="en" ? "Most used seats: " : "被坐得最久的座位：")+
        busy.slice(0,4).map(function(x){return x.id+"（"+x.pct+"%）";}).join("、")+"。");
''',
        '''      var windows = occ.slice(0,4).map(function(r){return fmt(r[0])+"-"+fmt(r[1]);});
      var conclZh=[], conclEn=[];
      conclZh.push(occ.length ? "全片出现人影的时段："+windows.join("、")+"。" : "全片没有稳定的座位占用信号。");
      conclEn.push(occ.length ? "People appear during "+windows.join(", ")+"." : "No steady occupancy detected.");
      if(busy.length){
        conclZh.push("被坐得最久的座位："+busy.slice(0,4).map(function(x){return x.id+"（"+x.pct+"%）";}).join("、")+"。");
        conclEn.push("Most used seats: "+busy.slice(0,4).map(function(x){return x.id+" ("+x.pct+"%)";}).join(", ")+".");
      }
''',
        "localAnalyze.concl")

    add('        events:[], frames:[], conclusions:concl,\n',
        '        events:[], frames:[], conclusions:conclZh, conclusions_en:conclEn,\n',
        "localAnalyze.data")

    add('      status.textContent=t("up.done")+"（"+timeline.length+" 采样点）";\n',
        '      status.textContent = (lang === "en")\n'
        '        ? t("up.done")+" ("+timeline.length+" samples)"\n'
        '        : t("up.done")+"（"+timeline.length+" 采样点）";\n',
        "status.done")

    add('      status.textContent=t("up.fail")+"："+e.message;\n',
        '      status.textContent = t("up.fail") + (lang === "en" ? ": " : "：") + e.message;\n',
        "status.fail")

    for old, new, label in P:
        assert s.count(old) == 1, "anchor %s count=%d" % (label, s.count(old))
        s = s.replace(old, new, 1)
        print("[patch] %-22s OK" % label)

    io.open(SRC, "w", encoding="utf-8", newline="").write(s)
    print("[src ] %s %d bytes" % (os.path.basename(SRC), len(s.encode("utf-8"))))
else:
    print("[skip] 已是打过补丁的版本")

os.makedirs(os.path.dirname(DIST), exist_ok=True)
shutil.copyfile(SRC, DIST)
print("[dist] public-site/dist/analysis.html %d bytes" % os.path.getsize(DIST))
