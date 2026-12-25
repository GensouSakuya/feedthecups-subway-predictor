/*
 * 酒吧关卡（原浆 / 精酿 / 调酒 / 雪克）的调制说明：
 *   - 啤酒泡：复刻 DrinkCup.gd:Beer_In_Logic / Water_In_Logic / _BeerTop_Show，穷举倒酒顺序，
 *     算出每个溢出等级怎么倒
 *   - 雪克杯预制酒液：复刻 DrinkCup.gd:return_Liquid_Ani 里的 10 个复合酒液配比
 *   - 冰块、搅拌、气泡量：OrderLogic.gd 的 IceBreak / Mixd / Pop 检查
 *
 * 浏览器和 Node 都能加载。
 */
(function (root) {
  "use strict";

  const BEERS = ["拉格", "艾尔", "皮尔森", "IPA", "小麦", "世涛"];
  const CUP = { S: { cap: 2, name: "小杯" }, M: { cap: 4, name: "中杯" }, L: { cap: 6, name: "大杯" } }; // 啤酒教程：2/4/6 份
  const POP_LABEL = ["无溢出", "少量溢出", "中量溢出", "大量溢出"]; // 教程「信息-文字说明-230」
  const ICE = {
    2: { name: "碎冰", cubes: 1 },
    3: { name: "圆冰（冰球）", cubes: 1 },
    4: { name: "长冰", cubes: 2 }, // IceBox.gd:231-239，长冰用 2 份冰块
    5: { name: "去冰", cubes: 0 },
  };

  // DrinkCup.gd:2133-2260 return_Liquid_Ani：雪克杯里「摇匀」后变成的复合酒液。
  // parts：每批（n=1）的原料；yield：每批得到的份数；egg：每批需要的鸡蛋液；juice：每个原料出几份液体
  const SHAKE = {
    金酸: { yield: 2, parts: [["金酒", 1, 1], ["柠檬", 1, 1]], egg: 0 },
    威士忌酸: { yield: 2, parts: [["威士忌", 1, 1], ["柠檬", 1, 1]], egg: 1 },
    伏特加酸: { yield: 3, parts: [["伏特加", 2, 1], ["椰子水", 1, 1]], egg: 0 },
    白兰地酸: { yield: 3, parts: [["白兰地", 2, 1], ["柠檬", 1, 1]], egg: 1 },
    龙舌兰酸: { yield: 3, parts: [["龙舌兰", 2, 1], ["柠檬", 1, 1]], egg: 0 },
    蛋奶酒: { yield: 3, parts: [["奶油利口酒", 2, 1], ["朗姆酒", 1, 1]], egg: 1 },
    奶酒: { yield: 2, parts: [["鲜奶油", 1, 1], ["白兰地", 1, 1]], egg: 0 },
    咖啡酒: { yield: 2, parts: [["伏特加", 1, 1], ["咖啡利口酒", 1, 1]], egg: 0 },
    蓝橙酒: { yield: 2, parts: [["蓝橙力娇酒", 1, 1], ["龙舌兰", 1, 1]], egg: 0 },
    红橙酒: { yield: 3, parts: [["橙子", 1, 2], ["红酒", 1, 1]], egg: 0 }, // 1 颗橙子榨 2 份汁（教程 257）
  };

  // PopCap.gd CHECK_DIC：汽水壶里「水 : 浓缩原浆」的份数配比（成品总份数 = 各项之和）
  const SODA = {
    可乐: { water: 5, pop_cola: 1 }, 柠汽: { water: 4, pop_lime: 1 }, 蓝汽: { water: 3, pop_blueorange: 1 }, 薄汽: { water: 2, pop_mint: 1 }, 荔汽: { water: 1, pop_lychee: 1 },
    柠可: { water: 5, pop_cola: 1, pop_lime: 1 }, 炸弹: { water: 2, pop_cola: 1, pop_lime: 3 }, 薄可: { water: 5, pop_cola: 2, pop_mint: 1 },
    醒脑: { water: 3, pop_cola: 1, pop_mint: 2 }, 蓝可: { water: 6, pop_cola: 1, pop_blueorange: 1 }, 变异: { water: 3, pop_cola: 1, pop_blueorange: 3 },
    荔可: { water: 4, pop_cola: 2, pop_lychee: 1 }, 爱恋: { water: 3, pop_cola: 2, pop_lychee: 3 }, 青柠蓝柑: { water: 2, pop_blueorange: 1, pop_lime: 1 },
    薄荷青柠: { water: 2, pop_mint: 1, pop_lime: 2 }, 荔枝蓝柑: { water: 3, pop_lychee: 3, pop_blueorange: 2 }, 薄荷荔枝: { water: 2, pop_mint: 2, pop_lychee: 3 },
  };
  const POP_NAME = { pop_cola: "可乐浓缩原浆", pop_lime: "青柠浓缩原浆", pop_blueorange: "蓝柑浓缩原浆", pop_mint: "薄荷浓缩原浆", pop_lychee: "荔枝浓缩原浆" };
  // 汽水壶（PopCap.gd）：原浆每次倒 5 份，水按配比补满，总量不能超过 Liquid_Max（基础 40，软饮机升级 50 / 升级+ 60，这里按 60）。
  // 所以一壶最多调多少份：每种原浆的份数 = 5 × 配比份数 × j，总份数 = 5 × 配比总和 × j，取总份数 ≤ 60 的最大 j。
  // ratio = 「原浆 : …… : 水」的份数比；parts = 装满一壶时每种成分的量（原浆按瓶：一瓶 10 份；水按份），水排最后；yield = 一壶最多出多少份
  const POT_MAX = 60; // 软饮机升级+ 后的最大容量（基础 40、升级 50）
  const sodaInfo = (key) => {
    const r = SODA[key];
    if (!r) return null;
    const ks = Object.keys(r).filter((k) => k !== "water").concat(["water"]), sum = ks.reduce((a, k) => a + r[k], 0); // 水放最后
    const j = Math.max(1, Math.floor(POT_MAX / (5 * sum)));
    return {
      ratio: ks.map((k) => r[k]).join(" : "),
      yield: 5 * sum * j,
      parts: ks.map((k) => ({ name: k === "water" ? "水" : POP_NAME[k], num: k === "water" ? 5 * r[k] * j : 5 * r[k] * j / 10, unit: k === "water" ? "" : "瓶", icon: k === "water" ? "Icon_liquid_water_all" : undefined, show: true })),
    };
  };

  const runsOf = (names) => {
    const runs = [];
    for (const n of names) {
      const last = runs[runs.length - 1];
      if (last && last.name === n) last.num++;
      else runs.push({ name: n, num: 1 });
    }
    return runs;
  };
  const runText = (runs) => runs.map((r) => r.name + "×" + r.num).join(" → ");

  // 一次倒入的结果。s = {c: 已占份数, b: 啤酒, f: 泡, m: 泡的历史最大值, foam: 杯里是否出现过泡}
  function pour(s, isBeer, cap) {
    const n = { c: s.c, b: s.b, f: s.f, m: s.m, foam: s.foam };
    if (isBeer) {
      if (n.c < cap) {
        n.c++; n.b++;
        if (n.c < cap) { n.c++; n.f++; n.foam = true; if (n.f > n.m) n.m = n.f; } // 每份啤酒带 1 份泡，装不下就不带
      } else if (n.f > 0) { n.f--; n.b++; } // 满了：新倒入的挤掉 1 份泡 = 溢出 1 级
      else return null;
    } else if (n.c < cap) n.c++;
    else if (n.foam && n.f > 0) n.f--;
    else return null;
    return n;
  }

  // 返回 [{ p, ways: [runs...] }]，p = 溢出等级。others：配方里的其它液体 [{name,num}]（按配方顺序）
  function beerLevels(cap, beerName, N, others, beerIdx, ordered) {
    const O = others.reduce((a, x) => a + x.num, 0);
    const found = new Map(); // p -> Map(key -> runs)
    const add = (p, tokens) => {
      // tokens：'b' 或 其它液体的名字
      const runs = runsOf(tokens.map((t) => (t === "b" ? beerName : t)));
      if (!found.has(p)) found.set(p, new Map());
      found.get(p).set(runText(runs), runs);
    };
    const start = { c: 0, b: 0, f: 0, m: 0, foam: false };
    if (ordered) {
      // 配方要求顺序：各组按配方顺序倒，啤酒倒几份可变
      for (let k = 1; k <= N; k++) {
        let s = start, ok = true;
        const tokens = [];
        const groups = [];
        others.forEach((o, i) => { if (i === beerIdx) groups.push({ beer: true }); groups.push(o); });
        if (beerIdx >= others.length) groups.push({ beer: true });
        for (const g of groups) {
          const times = g.beer ? k : g.num;
          for (let j = 0; j < times && ok; j++) {
            s = pour(s, !!g.beer, cap);
            if (!s) { ok = false; break; }
            tokens.push(g.beer ? "b" : g.name);
          }
          if (!ok) break;
        }
        if (ok && s.b + s.f === N) add(s.m - s.f, tokens);
      }
    } else {
      // 不限顺序：枚举「啤酒 / 其它」的所有排列（其它液体之间的先后不影响泡）
      const flat = [];
      others.forEach((o) => { for (let j = 0; j < o.num; j++) flat.push(o.name); });
      const rec = (s, o, tokens) => {
        if (o === O && s.b + s.f === N) { add(s.m - s.f, tokens.map((t, i) => t)); }
        if (tokens.length > cap + N + O) return;
        if (o < O) { const n = pour(s, false, cap); if (n) rec(n, o + 1, tokens.concat([flat[o]])); }
        if (s.b < N) { const n = pour(s, true, cap); if (n) rec(n, o, tokens.concat(["b"])); }
      };
      rec(start, 0, []);
    }
    const out = [];
    for (const [p, ways] of found) {
      // 优先：其它液体连着倒（少切换）、总段数少
      const otherRuns = (r) => r.filter((x) => x.name !== beerName).length;
      const list = [...ways.values()].sort((a, b) => otherRuns(a) - otherRuns(b) || a.length - b.length || runText(a).localeCompare(runText(b)));
      out.push({ p, ways: list.slice(0, 2) });
    }
    return out.sort((a, b) => a.p - b.p);
  }

  function shakeBatches(f) {
    const out = [];
    for (const ing of f.ingredients || []) {
      const c = SHAKE[ing.name];
      if (!c) continue;
      const n = Math.ceil(ing.num / c.yield);
      const parts = c.parts.map(([name, num, juice]) => ({ name, num: num * n, liquid: num * n * juice }));
      out.push({
        name: ing.name, need: ing.num, yield: c.yield * n, n,
        parts, egg: c.egg * n, liquid: parts.reduce((a, x) => a + x.liquid, 0),
      });
    }
    return out;
  }

  function barInfo(f) {
    if (!f || !(f.Type || []).includes("WINE")) return null;
    const ings = f.ingredients || [];
    const cup = CUP[f.CupType] || null;
    const info = {
      cup: cup && { size: f.CupType, name: cup.name, cap: cup.cap },
      pop: f.popMax || 0,
      mixd: f.mixd,
      steps: [],
      notes: [],
    };
    const beerIdx = ings.findIndex((i) => BEERS.includes(i.name));
    const shakes = shakeBatches(f);
    const hasEgg = shakes.some((s) => s.egg);

    // ---------- 啤酒 ----------
    if (beerIdx >= 0 && cup) {
      const beer = ings[beerIdx];
      const others = ings.filter((_, i) => i !== beerIdx).map((i) => ({ name: i.name, num: i.num }));
      const idxInOthers = ings.slice(0, beerIdx).length; // 啤酒在配方里的位置（只算它前面的组数）
      const levels = beerLevels(cup.cap, beer.name, beer.num, others, idxInOthers, !!f.ordered);
      const requestMax = f.extraPop || f.beerPop || 0; // OrderLogic.gd:619-628
      info.kind = "beer";
      info.beer = { name: beer.name, num: beer.num, levels, requestMax, labels: POP_LABEL };
    } else if (f.makeType === "7") {
      info.kind = shakes.length ? "shaker" : "cocktail";
    }

    // ---------- 冰 ----------
    const ice = ICE[f.iceBreak];
    if (info.kind === "cocktail" || info.kind === "shaker") {
      info.ice = f.iceBreak === 5 ? "去冰（杯里不放冰）" : ice ? "杯里先放" + ice.name + "（" + ice.cubes + " 份冰块）" : "";
    }
    if (info.kind === "cocktail" || info.kind === "shaker") {
      if (ice && f.iceBreak !== 5) {
        info.steps.push("杯中先加冰：" + ice.name + "（消耗 " + ice.cubes + " 份冰块；冰块来自保温箱 + 冷冻柜，按形状切好）");
      } else if (f.iceBreak === 5) {
        info.steps.push("不加冰（去冰）：酒液在雪克杯里摇好后过滤掉冰再倒出");
      }
    }

    // ---------- 雪克杯 ----------
    if (shakes.length) {
      info.shakes = shakes;
      for (const s of shakes) {
        const parts = s.parts.map((x) => x.name + "×" + x.num).join(" + ") + (s.egg ? " + 鸡蛋液×" + s.egg : "");
        info.steps.push("雪克杯做「" + s.name + "」：" + parts + " + 碎冰 1 份 → 摇匀，得到 " + s.yield + " 份，本杯用 " + s.need + " 份" +
          (s.yield > s.need ? "（多出的留在雪克杯里）" : ""));
      }
      info.notes.push("摇好的酒液是去冰的，所以要冰的话，冰块必须提前放进酒杯；每个雪克杯只加一次碎冰，可按倍数一次多做");
      if (shakes.some((s) => s.liquid > 4)) {
        info.notes.push("有一批的液体超过 4 份：在「难度-雪克」下会触发抛接雪克杯的表演，接住 +4 份酒液，失败加压力");
      }
    }

    // ---------- 倒入 ----------
    if (info.kind === "cocktail" || info.kind === "shaker") {
      const names = ings.map((i) => {
        const c = SHAKE[i.name];
        return c ? "「" + i.name + "」×" + i.num + "（雪克杯酒液）" : i.name + "×" + i.num;
      });
      if (f.ordered) info.steps.push("依次倒入（顺序固定，分层）：" + names.join(" → "));
      else info.steps.push("倒入：" + names.join("、") + "（不限顺序）");
    }

    // ---------- 搅拌 ----------
    if (f.mixd === 1) info.steps.push("倒完后搅拌");
    else if (f.mixd === 2) info.steps.push("不要搅拌（分层，只看倒入顺序）");

    if (f.can && f.can.includes("热") && info.kind) info.notes.push("热饮版本要用蒸汽机加热");
    if (hasEgg) info.notes.push("鸡蛋液的数量要和上面写的一致，加在雪克杯里一起摇，不算液体");
    return info;
  }

  const api = { barInfo, BEERS, SHAKE, SODA, sodaInfo, POP_LABEL };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SubwayBar = api;
})(typeof window !== "undefined" ? window : globalThis);
