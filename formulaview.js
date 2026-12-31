/* 配方卡片渲染（图标、配料、酒吧说明），index.html 和 levels.html 共用。
 * 用法：const V = SubwayView.create(() => 当天的难度词条数组); V.formulaCard(f) / V.barGuide({menu, extras}) */
(function (root) {
  function create(getDevils, opts) {
    opts = opts || {};
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const { barInfo, SHAKE: SHAKE_TABLE, sodaInfo } = root.SubwayBar;
    const curDevils = { includes: (x) => (getDevils() || []).includes(x) };
  // ---- 酒吧：啤酒泡 / 调酒 / 雪克杯 ----
    // 啤酒泡溢出等级图标（Wiki 的 Ui_icon_state_beer_1/2/3，目前 Wiki 缺，缺图时显示文字）；无溢出没有图标，用文字
    function popIcon(p, labels) {
      const t = labels[p] || "溢出" + p + "级";
      return p >= 1 && p <= 3 && ICONS["Ui_icon_state_beer_" + p]
        ? '<img class="pop" src="' + ICONS["Ui_icon_state_beer_" + p] + '" alt="' + esc(t) + '" title="' + esc(t) + '" referrerpolicy="no-referrer">' : esc(t);
    }
  
    // 游戏里的物品图标（build_icons.py 从 ui_pack 裁出）；没有图标时退回文字
    // 图标引用外站图片（B 站 Wiki 优先，其次 feedthecups.wiki；地址见 icons.js，由 build_icons.py 维护）
    const ICONS = window.SUBWAY_ICONS || {};
    // 先按图标名查，再按中文名（"n:" 前缀）查；Wiki 都没有的退回文字
    const iconUrl = (icon, name) => ICONS[icon] || ICONS["n:" + name];
    // 酱类的 _up / _down 图是 36×142 的细高图（图标 + 长箭头），不能压成方块：按图标所在的一端裁出来
    // 比例 = 图标块（连边距）的高 / 宽，量自原图：巧克力 36×28、焦糖 32×29（箭头在块下面 / 上面，不能带进来）
    const giCls = (icon) => {
      const m = /^Icon_syrup_(chocolate|caramel)_(up|down)$/.exec(icon || "");
      return m ? "gi crop-" + (m[2] === "up" ? "top" : "bot") + " sy-" + m[1] : "gi";
    };
    // 没有图标的液体（雪克杯调制酒等）：用游戏里的液体颜色画纯色圆（data.js 的 liquidColor）
    const COLOR = window.SUBWAY_DATA.liquidColor || {};
    const dot = (name) => '<span class="gi dot" style="background:' + COLOR[name] + '" title="' + esc(name) + '"></span>';
    const gi = (icon, name) => iconUrl(icon, name)
      ? '<img class="' + giCls(icon) + '" src="' + iconUrl(icon, name) + '" alt="' + esc(name) + '" title="' + esc(name) + '" loading="lazy" referrerpolicy="no-referrer">'
      : COLOR[name] ? dot(name) : esc(name);
    const STATE_ICON = { 常温: "Ui_icon_state_cold", 冰: "Ui_icon_state_ice", 热: "Ui_icon_state_hot" };
    const ICON_BY_NAME = window.SUBWAY_DATA.iconByName || {};
    // 一串成分：图标 + ×数量，用 + 连接
    const partsHtml = (list) => list.map((x) => gi(x.icon || ICON_BY_NAME[x.name], x.name) + (x.num > 1 || x.show ? "<b>×" + x.num + (x.unit || "") + "</b>" : "")).join('<i>+</i>');
    const iconMap = (f) => {
      const m = Object.assign({}, ICON_BY_NAME);
      (f.ingredients || []).forEach((i) => { if (i.icon) m[i.name] = i.icon; });
      return m;
    };
  
    // 雪克杯按装满 6 份液体展示；升级 / 升级+ 摇匀时每 3 份液体多得 1 / 2 份（DrinkCup.gd 的 _LiquidAdd）
    const SHAKE_FULL = 6;
    const shakeFull = (name) => {
      const c = SHAKE_TABLE[name], liq = c.parts.reduce((a, p) => a + p[1] * p[2], 0), n = SHAKE_FULL / liq;
      const add = (k) => Math.floor(SHAKE_FULL * k / 3);
      return { parts: c.parts.map((p) => ({ name: p[0], num: p[1] * n })), egg: c.egg * n, out: SHAKE_FULL + add(2), out1: SHAKE_FULL + add(1), out0: SHAKE_FULL };
    };
    // 竖排单元：图标（+ 数量）在上，小字名称在下
    const vu = (icon, name, n, unit) => '<span class="vu"><span class="ib">' + gi(icon, name) + (n > 1 || unit ? '<b class="x">×' + n + (unit || "") + "</b>" : "") + '</span><small>' + esc(name) + "</small></span>";
    const shakeParts = (sh) => sh.parts.map((p) => vu(ICON_BY_NAME[p.name], p.name, p.num)).join('<i class="pl">+</i>') +
      (sh.egg ? '<i class="pl">+</i>' + vu(ICON_BY_NAME["鸡蛋液"], "鸡蛋液", sh.egg) : "") + '<i class="pl">+</i>' + vu(ICON_BY_NAME["碎冰"], "碎冰", 1);

    function barBlock(f) {
      const b = barInfo(f);
      if (!b || !b.kind) return "";
      const cup = b.cup ? b.cup.name + " " + b.cup.cap + " 份" : "";
      const hints = [];
      if (b.pop) {
        hints.push("气泡量要求 " + b.pop + " 级" +
          (b.kind === "beer" ? "：金属酒桶离气瓶越近，啤酒的气量越足" : "：气泡水机 / 气瓶加气，直到气泡状态达标"));
      }
      if (b.kind === "beer") {
        const be = b.beer;
        const icons = iconMap(f);
        const on = curDevils.includes("难度-啤酒泡");
        const rows = be.levels.map((l) => {
          const req = on && l.p <= be.requestMax;
          return '<tr><td class="lv">' + popIcon(l.p, be.labels) + (req ? '<span class="req">可能被要求</span>' : "") + "</td><td>" +
            l.ways.map((w, i) => '<span class="way' + (i ? " alt" : "") + '">' +
              w.map((r) => gi(icons[r.name], r.name) + "×" + r.num).join(' <span class="arrow">→</span> ') + "</span>").join("") + "</td></tr>";
        }).join("");
        const head = '<div class="bh">🍺 啤酒泡<small>' + esc(cup) + " · 配方的「" + esc(be.name) + "×" + be.num + "」= 啤酒 + 泡共 " + be.num + " 份</small></div>";
        const note = opts.fixed ? "" : on
          ? '<div class="st">有「难度-啤酒泡」：顾客随机要求 ' + popIcon(0, be.labels) + " ~ " + popIcon(be.requestMax, be.labels) + "，等级不对不影响出杯，但拿不到好评</div>"
          : '<div class="st">没有「难度-啤酒泡」：顾客不指定，按「无溢出」做；溢出了也能出杯，但拿不到好评</div>';
        const mix = f.mixd === 1 ? "<li>倒完后搅拌</li>" : f.mixd === 2 ? "<li>不要搅拌（分层，只看倒入顺序）</li>" : "";
        const sodaHint = hints.length ? "<li>" + hints.map(esc).join("；") + "</li>" : "";
        return '<div class="bar">' + head + "<table>" + rows + "</table>" + note +
          (mix || sodaHint ? "<ul>" + mix + sodaHint + "</ul>" : "") + "</div>";
      }
      return "";
    }
  
    // 调酒 / 雪克的要点：冰、搅拌、热饮、气泡量，放在配方卡片的一行里
    function barTags(f) {
      const b = barInfo(f);
      if (!b || !b.kind || b.kind === "beer") return "";
      const t = [];
      if (b.ice) t.push(b.ice);
      if (f.mixd === 1) t.push("搅拌");
      else if (f.mixd === 2) t.push("分层·不搅");
      if (f.can && f.can.includes("热")) t.push("热饮用蒸汽机");
      if (b.pop) t.push("气泡量 " + b.pop + " 级");
      return t.map((x) => '<span class="tag">' + esc(x) + "</span>").join("");
    }
  
    function barGuide(p) {
      const list = p.menu.concat(p.extras);
      const infos = list.map(barInfo).filter((b) => b && b.kind);
      if (!infos.length) return "";
      const kinds = new Set(infos.map((b) => b.kind));
      const parts = [];
      if (kinds.has("beer")) {
        parts.push("<li><b>啤酒泡</b>：每倒 1 份啤酒会带 1 份泡（杯子装不下就不带）；杯子满了以后，再倒任何液体都会把 1 份泡挤出去，挤出几份泡就是溢出几级。" +
          "杯子容量：小杯 2 / 中杯 4 / 大杯 6 份。配方里标的啤酒数 = 啤酒 + 泡，所以不是成本数量。</li>");
        if (!opts.fixed) parts.push("<li>顾客只有在「难度-啤酒泡」词条日才会指定溢出等级（0 到该配方的上限）；没有这个词条时，等级不是 0 也能出杯，但拿不到好评。</li>");
      }
      if (kinds.has("cocktail") || kinds.has("shaker")) {
        parts.push("<li><b>冰</b>：碎冰 / 圆冰用 1 份冰块，长冰用 2 份冰块；冰块用保温箱装水放进冷冻柜冻出来，再按形状切。要冰的话先放进空杯，再倒酒。「去冰」就是不放冰。</li>");
        parts.push("<li><b>搅拌</b>：配方标「搅拌」的倒完后要搅；标「分层」的不能搅，倒入顺序必须一致；其余不限顺序。</li>");
      }
      const used = new Map();
      infos.forEach((b) => (b.shakes || []).forEach((s) => used.set(s.name, s)));
      let table = "";
      if (used.size) {
        const rows = [...used.keys()].map((n) => {
          const sh = shakeFull(n);
          return '<tr><td>' + vu(ICON_BY_NAME[n], n, 1).replace('<b class="x">', "<b hidden>") + '</td><td class="shk">' + shakeParts(sh) + "</td><td>" + sh.out + " 份<br><small>升级 " + sh.out1 + " · 无升级 " + sh.out0 + "</small></td></tr>";
        }).join("");
        table = "<li><b>雪克杯酒液</b>（按装满 6 份液体展示；碎冰只加 1 份；升级 / 升级+ 摇匀时每 3 份液体多得 1 / 2 份）：" +
          '<table><tr><th>酒液</th><th>装满时的原料</th><th>摇出</th></tr>' + rows + "</table></li>";
      }
      return '<details class="guide"><summary>酒吧调制规则（本菜单涉及的）</summary><ul>' + parts.join("") + table + "</ul></details>";
    }
  
    // 出品：先是出品温度，再是顾客可点的温度，都用游戏的温度图标
    // 名称 + 对应图标；没有图标的退回文字标签
    function iconTags(names, icons) {
      return (names || []).map((x, k) => (iconUrl(icons && icons[k], x) ? '<span class="tag ic">' + gi(icons && icons[k], x) + "</span>" : '<span class="tag">' + esc(x) + "</span>")).join("");
    }
    // 糖：1 白糖，2 零卡糖，3 两种都能放（BuyLogic.gd:54-70）
    function sugarIcons(f) {
      const w = { n: "白糖", i: "Ui_icon_state_sweet" }, z = { n: "零卡糖", i: "Ui_icon_state_sweetfree" };
      const list = f.SugarType === "1" ? [w] : f.SugarType === "2" ? [z] : f.SugarType === "3" ? [w, z] : [];
      return list.map((x) => '<span class="tag ic">' + gi(x.i, x.n) + "</span>").join("");
    }
  
    function stateIcons(f) {
      const one = (t) => '<span class="tag ic">' + gi(STATE_ICON[t], t) + "</span>";
      return (f.finish ? one(f.finish) : "") + (f.can && f.can.length ? ' <span class="arrow">顾客可点</span> ' + f.can.map(one).join("") : "");
    }
  
    // 蛋卷冰淇淋：每 2 个配料一层（S=1 层、M=2 层、L=3 层）；一层里两个同口味就是只挤一种（图标序列里第二个为空），
    // 两个不同口味就是同时挤出两种
    const layered = (f) => /^蛋卷/.test(f.key || "") && (f.ingredients || []).length >= 2 && f.ingredients.length % 2 === 0;
    const byLayer = (f, items) => {
      const ing = f.ingredients, out = [];
      for (let i = 0; i < items.length; i += 2) {
        const same = ing[i].key === ing[i + 1].key;
        out.push('<span class="lyr"><i>第' + (i / 2 + 1) + "层</i>" + (same ? items[i] : items[i] + items[i + 1]) + "</span>");
      }
      return out.join("");
    };

    function formulaCard(f) {
      const row = (k, v) => (v ? '<div class="fm-r" data-k="' + k + '"><span class="k">' + k + '</span><span class="v">' + v + "</span></div>" : "");
      const tags = (arr) => arr.map((x) => '<span class="tag">' + esc(x) + "</span>").join("");
      const bar = barInfo(f);
      const ings = (f.ingredients || []).map((i) => {
        if (i.parts) {
          // 「N号冰」是破壁出来的复合配料，数字是成分个数，不是份数
          const parts = partsHtml(i.parts);
          return '<span class="ing mix"><b class="mn">' + esc(i.name) + "</b>" +
            (i.machine ? '<span class="arrow">' + esc(i.machine) + "</span>" : "") + '<span class="pt">' + parts + "</span></span>";
        }
        const sk = bar && bar.shakes && bar.shakes.find((x) => x.name === i.name);
        if (sk) {
          // 雪克杯里摇出来的复合酒液：原料 + 碎冰 → 份数
          const sh = shakeFull(i.name);
          return '<span class="ing mix shk"><b class="mn">' + esc(i.name) + "×" + i.num + '</b><span class="arrow">雪克装满 6 份 → ' + sh.out + ' 份（升级 ' + sh.out1 + " · 无升级 " + sh.out0 + ')</span><span class="pt">' + shakeParts(sh) + "</span></span>";
        }
        const sd = sodaInfo(i.key);
        if (sd) {
          // 汽水：按「原浆 : 水」配比调，成分是装满一壶（最多 yield 份）时每种成分的量（原浆按瓶，水按份，水放最后）（和雪克杯调酒、破壁冰沙同样式）
          return '<span class="ing mix"><b class="mn">' + esc(i.name) + "×" + i.num + '</b><span class="arrow">配比 ' + sd.ratio + ' → 最多 ' + sd.yield + ' 份</span><span class="pt">' + partsHtml(sd.parts) + "</span></span>";
        }
        if (iconUrl(i.icon, i.name) || COLOR[i.name]) return '<span class="ing ic' + (f.ordered ? " o" : "") + '">' + gi(i.icon, i.name) + (i.num > 1 ? "<b>×" + i.num + "</b>" : "") + "</span>";
        return '<span class="ing' + (f.ordered ? " o" : "") + '">' + esc(i.name) + (i.num > 1 ? "<b>×" + i.num + "</b>" : "") + "</span>";
      });
      const sep = f.ordered ? ' <span class="arrow">→</span> ' : "";
      const sub = [f.key, (f.types || []).join("/"), f.CupType ? f.CupType + " 杯" : ""].filter(Boolean).join(" · ");
      return '<div class="fm"><div class="fm-h"><span class="fm-n">' + esc(f.name) + "</span>" +
        (f.rank ? '<span class="badge">R' + f.rank + "</span>" : "") +
        '<span class="fm-price">¥' + (f.price || 0) + "</span></div>" +
        '<div class="fm-s">' + esc(sub) + "</div>" +
        row("出品", stateIcons(f)) +
        row("配料", (layered(f) ? byLayer(f, ings) : ings.join(sep)) + (f.ordered ? ' <span class="arrow">（需按顺序）</span>' : "")) +
        row("装饰", iconTags(f.condiments, f.condIcons) + (f.top ? iconTags([f.top], [f.topIcon]) : "") + (f.hang ? iconTags([f.hang], [f.hangIcon]) : "")) +
        row("加料", iconTags(f.extras, f.extraIcons)) +
        row("采购", tags(f.bag || [])) +
        row("糖", sugarIcons(f)) +
        row("设备", tags(f.Machine || [])) +
        row("人气", f.popMult && f.popMult !== "0" ? "×" + esc(f.popMult) : "") +
        row("要点", barTags(f)) +
        barBlock(f) +
        "</div>";
    }
  
    // ---- 并排菜单栏：紧凑行 + 可拖到地图器具里的原料 ----
    // 原料注册表：key -> { key, name, url, cls, pl, why }；pl 是能放进哪类器具（见 build_data.py 的 place_of），空 = 放不进（why 说明）
    function itemRegistry(formulas) {
      const reg = {};
      const add = (key, name, icon, pl, why) => {
        if (!key || reg[key]) return;
        reg[key] = { key, name, icon, url: iconUrl(icon, name), color: COLOR[name] || "", cls: giCls(icon), pl: pl || "", why: why || "" };
      };
      const SP = window.SUBWAY_DATA.shakeParts || {};
      formulas.forEach((f) => {
        (f.ingredients || []).forEach((i) => add(i.key, i.name, i.icon, i.pl, i.why));
        (f.ingredients || []).forEach((i) => { if (SHAKE_TABLE[i.name]) SHAKE_TABLE[i.name].parts.forEach((p) => { const q = SP[p[0]]; if (q) add(q.key, q.name, q.icon, q.pl, q.why); }); });
        add(f.topKey, f.top, f.topIcon, "r");
        add(f.hangKey, f.hang, f.hangIcon, "r");
      });
      return reg;
    }
    // ---- 并排菜单栏：放大版饮品卡（原料可拖到地图器具里；啤酒泡 / 雪克杯 / 汽水直接摊开） ----
    const numHtml = (n, unit) => (n > 1 || unit ? '<b class="x">×' + n + (unit || "") + "</b>" : "");
    const vname = (name, icon) => '<span class="lvn vt">' + (COLOR[name] ? dot(name) : iconUrl(icon, name) ? gi(icon, name) : "") + "<small>" + esc(name) + "</small></span>";
    const unit = (icons, r) => '<span class="un">' + gi(icons[r.name], r.name) + numHtml(r.num, r.unit) + "</span>";
    // 啤酒泡每一级挑一种倒法：最高级「先倒啤酒再倒其他液体」，其余等级「先倒其他液体，最后按要求补啤酒」；
    // 配方有固定顺序时只有一种倒法（bar.js 只会给出一种）
    function pickWay(ways, p, max, beer) {
      if (ways.length < 2) return ways[0];
      const w = p === max ? ways.find((x) => x[0].name === beer) : ways.find((x) => x[x.length - 1].name === beer && x[0].name !== beer);
      return w || ways[0];
    }
    function beerCard(f, b) {
      const be = b.beer, icons = iconMap(f), on = curDevils.includes("难度-啤酒泡");
      const max = Math.max.apply(null, be.levels.map((l) => l.p));
      const rows = be.levels.map((l) => {
        const w = pickWay(l.ways, l.p, max, be.name);
        const live = on ? l.p <= be.requestMax : l.p === 0;
        return '<div class="lv' + (live ? "" : " off") + '"><span class="lvn">' + popIcon(l.p, be.labels) + (l.p >= 1 && ICONS["Ui_icon_state_beer_" + l.p] ? "<span>" + esc(be.labels[l.p] || "") + "</span>" : "") + "</span>" +
          '<span class="way">' + w.map((r) => unit(icons, r)).join('<i class="ar">→</i>') + "</span>" +
          (l.p === max && w[0].name === be.name && w.length > 1 ? '<em class="hint">先倒啤酒</em>' : "") +
          (on && live ? '<em class="req">可能要求</em>' : "") + "</div>";
      }).join("");
      return '<div class="blk beer"><div class="bh"><span class="tg">🍺 啤酒泡</span>' + esc(b.cup.name) + " " + b.cup.cap + " 份 · 配方「" + esc(be.name) + "×" + be.num + "」= 啤酒 + 泡</div>" + rows + "</div>";
    }
    // 可拖原料 chip（图标 + 数量在上，小字名称在下）；不能摆的退回竖排单元
    const mkChip = (reg) => (key, name, num, icon) => {
      const it = reg[key];
      if (!it) return vu(icon, name, num);
      const drag = !!it.pl;
      const body = it.url ? '<img class="' + it.cls + '" src="' + esc(it.url) + '" alt="' + esc(it.name) + '" draggable="false" referrerpolicy="no-referrer">' : COLOR[it.name] ? dot(it.name) : esc(it.name);
      const tip = it.name + (drag ? "：拖到地图上的器具里" : "：" + (it.why || ""));
      return '<span class="mi ' + (drag ? "dr" : "gr") + (it.url ? " ic" : "") + '" data-ing="' + esc(key) + '"' + (drag ? ' draggable="true"' : "") + ' title="' + esc(tip) + '"><span class="ib">' + body + (num > 1 ? "<b>×" + num + "</b>" : "") + '</span><span class="nm">' + esc(it.name) + "</span></span>";
    };
    function shakeCard(f, b, reg) {
      const chip = mkChip(reg), SP = window.SUBWAY_DATA.shakeParts || {};
      const rows = b.shakes.map((s) => {
        const sh = shakeFull(s.name);
        const items = sh.parts.map((p) => { const q = SP[p.name]; return q ? chip(q.key, q.name, p.num, q.icon) : vu(ICON_BY_NAME[p.name], p.name, p.num); }).join('<i class="pl">+</i>') +
          (sh.egg ? '<i class="pl">+</i>' + vu(ICON_BY_NAME["鸡蛋液"], "鸡蛋液", sh.egg) : "") + '<i class="pl">+</i>' + vu(ICON_BY_NAME["碎冰"], "碎冰", 1);
        return '<div class="lv">' + vname(s.name) + '<span class="way">' + items + "</span></div>";
      }).join("");
      return '<div class="blk shake"><div class="bh"><span class="tg">🍸 雪克杯</span>装满 ' + SHAKE_FULL + " 份液体 · 升级+ 额外多 " + (SHAKE_FULL * 2 / 3) + " 份 · 碎冰只加 1 份 · 原料可拖到地图</div>" + rows + "</div>";
    }
    function sodaCard(f) {
      const rows = (f.ingredients || []).map((i) => ({ i, sd: sodaInfo(i.key) })).filter((x) => x.sd).map(({ i, sd }) =>
        '<div class="lv">' + vname(i.name, i.icon) + '<span class="ratio">' + esc(sd.ratio) + '</span><span class="way">' +
        sd.parts.map((p) => unit({}, { name: p.name, num: p.num, unit: p.unit || "" })).join('<i class="pl">+</i>') +
        '</span><span class="out">→ <b>' + sd.yield + "</b> 份</span></div>").join("");
      return rows ? '<div class="blk soda"><div class="bh"><span class="tg">🥤 汽水</span>配比 原浆 : 水 · 按 60 份壶装满</div>' + rows + "</div>" : "";
    }
    // 杯子颜色示意（雪克杯调酒饮品，放在卡片右上）：每份液体一层，按倒入顺序从底到顶；配方要搅拌就像游戏里一样，搅完所有层取平均色
    // （DrinkCup.gd _ColorShow / _Color_Mixed：水 137,228,245,100 参与混色时按 255,255,255,100 算）
    function glass(f, b) {
      const RGBA = window.SUBWAY_DATA.liquidRGBA || {};
      const cap = b.cup ? b.cup.cap : 6;
      let layers = [];
      (f.ingredients || []).forEach((i) => { const c = RGBA[i.key]; for (let k = 0; k < i.num; k++) layers.push({ c, name: i.name }); });
      layers = layers.slice(0, cap);
      if (!layers.length || layers.some((l) => !l.c)) return "";
      const css = (c) => "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + (c[3] / 255).toFixed(2) + ")";
      const mixed = f.mixd === 1;
      let fill = layers.map((l) => l.c);
      if (mixed) {
        const norm = fill.map((c) => (c[0] === 137 && c[1] === 228 && c[2] === 245 && c[3] === 100 ? [255, 255, 255, 100] : c));
        const avg = [0, 1, 2, 3].map((j) => Math.round(norm.reduce((a, c) => a + c[j], 0) / norm.length));
        fill = fill.map(() => avg);
      }
      const rows = [];
      for (let k = 0; k < cap; k++) rows.push(fill[k] ? '<i style="background:' + css(fill[k]) + '"></i>' : "<i></i>"); // 先放最底层
      const tip = (mixed ? "搅拌后：整杯混成一个颜色" : f.mixd === 2 || f.ordered ? "分层：从底到顶依次为 " : "倒入顺序（从底到顶）：") + (mixed ? "" : layers.map((l) => l.name).join(" → "));
      return '<span class="glass' + (mixed ? " mixed" : "") + '" title="' + esc(tip) + '"><span class="gl">' + rows.reverse().join("") + "</span><small>" + (mixed ? "混合" : "分层") + "</small></span>";
    }
    // 一张饮品卡：名称 + 价格 + 出品温度；原料（可拖）；酒吧块；装饰 / 小料（灰）；更多（点开才渲染完整配方）
    function menuCard(f, reg) {
      const chip = (key, name, num) => reg[key] ? mkChip(reg)(key, name, num) : mkChip({ [key]: { name, url: "", pl: "", why: "", cls: "gi" } })(key, name, num);
      const gray = (names, icons, why) => (names || []).map((n, k) => {
        const u = iconUrl(icons && icons[k], n);
        return '<span class="mi gr' + (u ? " ic" : "") + '" title="' + esc(n + "：" + why) + '">' + (u ? '<img class="' + giCls(icons && icons[k]) + '" src="' + esc(u) + '" alt="' + esc(n) + '" draggable="false" referrerpolicy="no-referrer">' : esc(n)) + "</span>";
      }).join("");
      const ings = (f.ingredients || []).map((i) => chip(i.key, i.name, i.num));
      const deco = (f.topKey ? chip(f.topKey, f.top, 1) : "") + (f.hangKey ? chip(f.hangKey, f.hang, 1) : "") +
        gray(f.condiments, f.condIcons, "放在小料冰柜（小料盒）") + gray(f.extras, f.extraIcons, "放在小料冰柜（小料盒）");
            const SP = window.SUBWAY_DATA.shakeParts || {};
      const shakeKeys = [].concat.apply([], (f.ingredients || []).filter((i) => SHAKE_TABLE[i.name]).map((i) => SHAKE_TABLE[i.name].parts.map((p) => SP[p[0]] && SP[p[0]].key)));
      const keys = (f.ingredients || []).map((i) => i.key).concat(shakeKeys, f.topKey ? [f.topKey] : [], f.hangKey ? [f.hangKey] : []).filter((k) => k && reg[k] && reg[k].pl);
      const b = barInfo(f);
      const bar = (b && b.kind === "beer" ? beerCard(f, b) : b && b.shakes && b.shakes.length ? shakeCard(f, b, reg) : "") + sodaCard(f);
      const tags = b && b.kind ? [b.ice, b.mixd === 1 ? "倒完搅拌" : b.mixd === 2 ? "分层 · 不搅拌" : "", b.pop ? "气泡量 " + b.pop + " 级" : ""].filter(Boolean) : [];
      const cup = b && b.shakes && b.shakes.length ? glass(f, b) : "";
      return '<div class="mrow" data-f="' + esc(f.key) + '" data-keys="' + esc(keys.join("|")) + '">' + cup + '<div class="mline"><span class="mn">' + esc(f.name) + '</span><span class="price">¥' + (f.price || 0) + "</span>" + stateIcons(f) +
        tags.map((t) => '<span class="tg2">' + esc(t) + "</span>").join("") + "</div>" +
        '<div class="ml">' + (layered(f) ? byLayer(f, ings) : ings.join(f.ordered ? '<i class="ar">→</i>' : "")) + (deco ? '<span class="md">' + deco + "</span>" : "") + "</div>" +
        bar + '<details class="more"><summary>更多</summary><div class="mfull"></div></details></div>';
    }

    // 菜单上方的一条速查：只写本菜单涉及的规则（取代默认折叠的「酒吧调制规则」）
    function ruleBar(p) {
      const infos = p.menu.concat(p.extras).map(barInfo).filter((b) => b && b.kind);
      const sodas = p.menu.concat(p.extras).some((f) => (f.ingredients || []).some((i) => sodaInfo(i.key)));
      const kinds = new Set(infos.map((b) => b.kind));
      const out = [];
      if (kinds.has("beer")) out.push("<span><b>🍺 啤酒泡</b> 最高级：<b>先倒啤酒</b>，再倒其他液体；其余等级：<b>先倒其他液体</b>，最后按要求补啤酒</span>");
      if (infos.some((b) => b.shakes && b.shakes.length)) out.push("<span><b>🍸 雪克杯</b> 装满 6 份液体，升级+ 摇出 10 份；碎冰只加 1 份</span>");
      if (sodas) out.push("<span><b>🥤 汽水</b> 原浆 : 水 按配比，一壶最多 60 份</span>");
      if (kinds.has("cocktail") || kinds.has("shaker")) out.push("<span><b>🧊 冰</b> 先放进空杯再倒酒；去冰就不放</span>");
      return out.length ? '<div class="rulebar">' + out.join("") + "</div>" : "";
    }

    return { esc, ICONS, iconUrl, gi, formulaCard, barGuide, itemRegistry, menuCard, ruleBar };
  }
  root.SubwayView = { create };
})(typeof window !== "undefined" ? window : globalThis);
