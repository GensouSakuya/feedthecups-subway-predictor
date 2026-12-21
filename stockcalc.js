/* 原料估算：给定当天菜单和预期杯数，算每种底层原料要备多少份。
 *
 * 模型：每杯独立、等概率从菜单 N 个条目里抽一个（游戏里没有点单权重）。
 * 原料 i 在条目 j 里用 a_ij 份，则每杯用量的均值 μ = mean(a_ij)，方差 σ² = mean(a_ij²) − μ²。
 * C 杯的总用量：期望 Cμ，标准差 √C·σ。建议备货 = (Cμ + z·√C·σ) × (1 + 损耗)，z = 1.645（95%），损耗 10%。
 * 穿透：咖啡机的奶泡和牛奶共用同一桶牛奶（每份 1 单位）；破壁的「N 号冰」展开成它的成分；水（水费不计）和冰块不计。
 */
(function (root) {
  const TEABAG_G = 60, BAG_G = 200; // 一个茶包 60g，一袋茶叶 200g（Bag.gd CurGram）
  const Z = 1.645; // 单侧 95%
  const LOSS = 0.1; // 废杯 / 重做 / 溢出
  const SKIP = new Set(["water", "水", "冰块", "碎冰"]);
  // 榨汁：一个水果出几份汁（Fruit.gd 的 Liquid_Count）；买的是整个水果，所以按「个」折合
  const JUICE = { 柠檬汁: ["柠檬", 1, "", 20], 橙子汁: ["橙子", 2, "", 20], 胡萝卜汁: ["胡萝卜", 3, "", 20], 黄瓜汁: ["黄瓜", 5, "", 12],
    甘蔗汁: ["甘蔗", 10, "", 5], 西芹汁: ["西芹", 8, "", 10], 苹果汁: ["苹果", 4, "", 12], 生姜汁: ["生姜", 3, "", 20] }; // 第 4 项：一箱几个（ItemConfig 的 BuyNum）
  const CREAM = { key: "ice_cream", name: "鲜奶油", icon: "Icon_liquid_bottle_cream", cap: 10, buy: 4 };
  const BATCH = 20; // 一箱冰淇淋出几份（IceCreamBox.gd 的 ItemMax；冰淇淋机升级 + 后是 30，这里按基础 20）
  // 汽水：汽水壶（PopCap.gd CHECK_DIC）按「水 : 浓缩原浆」份数配比出成品，成品总份数 = 水 + 各原浆之和；
  // 一瓶原浆 10 份（Bottle.gd 默认 Liquid_Count），一箱 4 瓶（ItemConfig BuyNum）。每份成品用掉 原浆份数 / 总份数 份原浆。水不计。
  const POP = { pop_cola: "可乐浓缩原浆", pop_lime: "青柠浓缩原浆", pop_blueorange: "蓝柑浓缩原浆", pop_mint: "薄荷浓缩原浆", pop_lychee: "荔枝浓缩原浆" };
  const SODA = {
    可乐: { water: 5, pop_cola: 1 }, 柠汽: { water: 4, pop_lime: 1 }, 蓝汽: { water: 3, pop_blueorange: 1 }, 薄汽: { water: 2, pop_mint: 1 }, 荔汽: { water: 1, pop_lychee: 1 },
    柠可: { water: 5, pop_cola: 1, pop_lime: 1 }, 炸弹: { water: 2, pop_cola: 1, pop_lime: 3 }, 薄可: { water: 5, pop_cola: 2, pop_mint: 1 },
    醒脑: { water: 3, pop_cola: 1, pop_mint: 2 }, 蓝可: { water: 6, pop_cola: 1, pop_blueorange: 1 }, 变异: { water: 3, pop_cola: 1, pop_blueorange: 3 },
    荔可: { water: 4, pop_cola: 2, pop_lychee: 1 }, 爱恋: { water: 3, pop_cola: 2, pop_lychee: 3 }, 青柠蓝柑: { water: 2, pop_blueorange: 1, pop_lime: 1 },
    薄荷青柠: { water: 2, pop_mint: 1, pop_lime: 2 }, 荔枝蓝柑: { water: 3, pop_lychee: 3, pop_blueorange: 2 }, 薄荷荔枝: { water: 2, pop_mint: 2, pop_lychee: 3 },
  };
  const SAUCE = { 挂壁焦糖: ["挂壁焦糖", "焦糖酱"], 上层焦糖: ["挂壁焦糖", "焦糖酱"], 挂壁巧克力: ["挂壁巧克力", "巧克力酱"], 上层巧克力: ["挂壁巧克力", "巧克力酱"] };
  // 雪克杯调制酒（bar.js 的 SHAKE，复刻 DrinkCup.gd return_Liquid_Ani）：每批 parts 里的原料，出 yield 份；按每份 = 1/yield 批折算
  const SPIRIT = { 金酒: "bottle_wine_gin", 威士忌: "bottle_wine_whisky", 伏特加: "bottle_wine_vodka", 白兰地: "bottle_wine_brandy", 龙舌兰: "bottle_wine_tequila",
    奶油利口酒: "bottle_wine_creamliqueur", 朗姆酒: "bottle_wine_rum", 咖啡利口酒: "bottle_wine_coffeeliqueur", 蓝橙力娇酒: "bottle_wine_blueliqueur", 红酒: "bottle_wine_redwine" };
  const SPIRIT_ICON = { bottle_wine_gin: "Icon_liquid_wine_gin", bottle_wine_whisky: "Icon_liquid_wine_whisky", bottle_wine_vodka: "Icon_liquid_wine_vodka", bottle_wine_brandy: "Icon_liquid_wine_brandy",
    bottle_wine_tequila: "Icon_liquid_wine_tequila", bottle_wine_creamliqueur: "Icon_liquid_wine_cream", bottle_wine_coffeeliqueur: "Icon_liquid_wine_coffee",
    bottle_wine_blueliqueur: "Icon_liquid_wine_blue", bottle_wine_redwine: "Icon_liquid_wine_red" };
  const shakeTable = () => { const b = root.SubwayBar || (typeof require !== "undefined" ? require("./bar.js") : null); return (b && b.SHAKE) || {}; };
  const mix = () => ((typeof window !== "undefined" && window.SUBWAY_DATA) || root.SUBWAY_DATA || {}).iceMix || {};
  const MILK = { key: "ice_milk", name: "鲜牛奶", icon: "Icon_liquid_bottle_milk", cap: 10, buy: 4 };

  // 一个条目每杯用到的底层原料：Map key -> { key, name, icon, cap, num }
  function usageOf(f) {
    const out = new Map();
    const add = (key, name, icon, cap, num, unit, buy) => {
      if (SAUCE[key]) { name = SAUCE[key][1]; key = SAUCE[key][0]; } // 挂壁 / 上层的焦糖、巧克力是同一种酱，买的都是「焦糖酱 / 巧克力酱」
      if (!key || SKIP.has(key) || SKIP.has(name) || !(num > 0)) return;
      const o = out.get(key) || { key, name, icon: icon || "", cap: cap || 0, buy: buy || 0, num: 0, unit: unit || (key === "coffeemaker_coffee" || key.startsWith("powder_") ? "包" : key.startsWith("tealeaf_") ? "个茶包" : "瓶"),
        brew: key.startsWith("powder_") ? "壶" : key.startsWith("tealeaf_") ? "桶" : "" }; // 一包速溶粉 = 一壶 10 份；一包茶 = 一桶 40 份
      o.num += num;
      out.set(key, o);
    };
    (f.ingredients || []).forEach((i) => {
      if (i.parts) i.parts.forEach((p) => add("n:" + p.name, p.name, p.icon, 0, p.num || 1));
      // 冰淇淋：一箱 = 1 瓶鲜牛奶 + 1 瓶鲜奶油 + 1 份口味原料，出 BATCH 份；每份冰淇淋 = 各占 1/BATCH
      else if (i.key.startsWith("icecream_") && mix()[i.key]) {
        const m = mix()[i.key];
        add(MILK.key, MILK.name, MILK.icon, MILK.cap, i.num * MILK.cap / BATCH, "", MILK.buy);
        add(CREAM.key, CREAM.name, CREAM.icon, CREAM.cap, i.num * CREAM.cap / BATCH, "", CREAM.buy);
        add(m.key, m.name, "", m.cap, i.num * m.cap / BATCH, m.cap > 1 ? "瓶" : "包", m.buy);
      }
      else if (SODA[i.key]) {
        const r = SODA[i.key], tot = Object.keys(r).reduce((a, k) => a + r[k], 0);
        Object.keys(r).forEach((k) => { if (k !== "water") add(k, POP[k], "", 10, i.num * r[k] / tot, "瓶", 4); });
      }
      else if (shakeTable()[i.key]) {
        const c = shakeTable()[i.key], per = i.num / c.yield; // 每份 = 1/yield 批
        c.parts.forEach(([nm, n]) => {
          if (SPIRIT[nm]) add(SPIRIT[nm], nm, SPIRIT_ICON[SPIRIT[nm]], 10, n * per, "", 4);
          else if (nm === "椰子水") add("ice_coconutwater", "椰子水", "Icon_liquid_bottle_coconutwater", 10, n * per, "", 4);
          else if (nm === "鲜奶油") add(CREAM.key, CREAM.name, CREAM.icon, CREAM.cap, n * per, "", CREAM.buy);
          else if (JUICE[nm + "汁"]) { const j = JUICE[nm + "汁"]; add("n:" + nm, nm, j[2], 1, n * per, "个", j[3]); } // 整果：每批 n 个
        });
        if (c.egg) add("鸡蛋", "鸡蛋", "Icon_hademade_egg", 1, c.egg * per, "个", 20);
      }
      else if (i.key === "coffeemaker_milkfoam") add(MILK.key, MILK.name, MILK.icon, MILK.cap, i.num, "", MILK.buy);
      else if (JUICE[i.key]) { const j = JUICE[i.key]; add("n:" + j[0], j[0], j[2], 1, i.num / j[1], "个", j[3]); }
      // 芝士牛奶：一锅 = 满满一瓶牛奶（10 份）+ 1 包芝士，出 10 份（MilkPot.gd / BuyLogic.gd）
      else if (i.key === "芝士牛奶") { add(MILK.key, MILK.name, MILK.icon, MILK.cap, i.num, "", MILK.buy); add("bag_cheeze", "奶酪", "", 1, i.num / 10, "包", 6); }
      else add(i.key, i.name, i.icon, i.cap, i.num, "", i.buy);
    });
    // 挂壁 / 上层是瓶装（Bottle.gd：每杯 Liquid_Count -1，默认 10）
    if (f.topKey) add(f.topKey, f.top, f.topIcon, 10, 1, "", f.topBuy);
    if (f.hangKey) add(f.hangKey, f.hang, f.hangIcon, 10, 1, "", f.hangBuy);
    return out;
  }

  // -> [{ key, name, icon, cap, exp, need, packs }]，按建议备货从多到少
  function estimate(menu, cups) {
    const n = menu.length;
    if (!n || !(cups > 0)) return [];
    const per = menu.map(usageOf);
    const keys = new Map();
    per.forEach((m) => m.forEach((o, k) => { if (!keys.has(k)) keys.set(k, o); }));
    const rows = [];
    keys.forEach((o, k) => {
      let s = 0, s2 = 0;
      per.forEach((m) => { const a = m.has(k) ? m.get(k).num : 0; s += a; s2 += a * a; });
      const mu = s / n, v = Math.max(0, s2 / n - mu * mu);
      const exp = cups * mu;
      const need = (exp + Z * Math.sqrt(cups) * Math.sqrt(v)) * (1 + LOSS);
      const tea = k.startsWith("tealeaf_");
      const packs = o.cap ? Math.ceil(need / o.cap - 1e-9) : null; // 茶：这里是茶包数（一包 = 一桶 40 份）
      const bags = tea && packs != null ? Math.ceil(packs * TEABAG_G / BAG_G - 1e-9) : null; // 茶叶袋数：一个茶包 60g，一袋 200g
      const bought = tea ? bags : packs; // 实际按箱买的单位：茶买的是袋
      rows.push({ key: k, name: o.name, icon: o.icon, cap: o.cap, unit: o.unit, exp, need, packs, bags, buy: o.buy,
        brew: o.brew, brews: o.brew && o.cap ? Math.ceil(need / o.cap - 1e-9) : null, // 需要煮的壶数 / 桶数
        brewsExp: o.brew && o.cap ? Math.ceil(exp / o.cap - 1e-9) : null,
        // 补货箱数：开局每种原料自带一箱，只需 1 箱（及以内）就不用补；不知道一箱几个的显示「—」
        boxes: bought != null && o.buy ? Math.max(0, Math.ceil(bought / o.buy - 1e-9) - 1) : null });
    });
    rows.sort((a, b) => b.need - a.need || a.name.localeCompare(b.name));
    return rows;
  }

  const api = { estimate, usageOf, Z, LOSS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SubwayStock = api;
})(typeof window !== "undefined" ? window : globalThis);
