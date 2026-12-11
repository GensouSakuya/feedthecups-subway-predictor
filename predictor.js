/*
 * 地铁「指定」模式预测核心。
 *
 * 复现 decompiled/SubStation.gd 的 call_Special_1_init：
 *   1. 种子 = int(str(年) + str(月) + str(日))（Steam 服务器 UTC 日期，月日不补零）
 *   2. Godot 3 RandomNumberGenerator = PCG32，seed(种子, 默认 inc)
 *   3. 严格按游戏里的调用顺序消耗 randi()
 *
 * 浏览器和 Node 都能加载（见文件末尾）。
 */
(function (root) {
  "use strict";

  const MASK64 = (1n << 64n) - 1n;
  const PCG_MULT = 6364136223846793005n;
  const PCG_DEFAULT_INC = 1442695040888963407n; // Godot 的 PCG_DEFAULT_INC_64

  class PCG32 {
    constructor(seed, initseq = PCG_DEFAULT_INC) {
      this.state = 0n;
      this.inc = ((BigInt(initseq) << 1n) | 1n) & MASK64;
      this.next();
      this.state = (this.state + (BigInt(seed) & MASK64)) & MASK64;
      this.next();
    }
    clone() {
      const c = Object.create(PCG32.prototype);
      c.state = this.state;
      c.inc = this.inc;
      return c;
    }
    next() {
      const old = this.state;
      this.state = (old * PCG_MULT + this.inc) & MASK64;
      const xs = Number((((old >> 18n) ^ old) >> 27n) & 0xffffffffn);
      const rot = Number(old >> 59n);
      return ((xs >>> rot) | (xs << ((-rot) & 31))) >>> 0;
    }
  }

  // ---- 游戏里写死的常量（SubStation.gd） ----
  const EXCLUDED_LEVELS = ["测试关卡", "新手引导第一关"];
  const LEVEL_TYPE_ARRAY = [
    "社区店1", "社区店2", "社区店3",
    "美食街1", "美食街2", "美食街3", "美食街4",
    "写字楼1", "写字楼2", "写字楼3", "写字楼4",
    "公园1", "公园2", "公园3", "公园4",
    "体育场1", "体育场2", "体育场3", "体育场4",
    "古街1", "古街2", "古街3", "古街4",
    "游乐园1", "游乐园2", "游乐园3", "游乐园4",
    "酒吧1", "酒吧2", "酒吧3", "酒吧4",
  ];
  const EARLY_LEVELS = [
    "社区店1", "美食街1", "美食街2", "写字楼1", "写字楼2", "公园1", "公园2",
    "体育场1", "体育场2", "古街1", "古街2", "游乐园1", "游乐园2", "酒吧1", "酒吧2",
  ];
  const OLD_DEVILS = [
    "难度-小偷", "难度-混混", "难度-批评家", "难度-学咖族",
    "难度-每日随机停电", "难度-设备故障", "难度-探店客", "难度-检查员",
    "难度-虫虫", "难度-大瓶顾客", "难度-双耳茶杯顾客", "难度-英式茶杯顾客",
    "难度-日式茶杯顾客", "难度-插队客", "难度-流浪杯",
  ];
  const NEW_DEVILS = [
    "难度-各种顾客", "难度-顾客垃圾", "难度-小程序下单", "难度-陨石", "难度-督导",
    "难度-快速出杯", "难度-极限出杯", "难度-跳单出杯", "难度-暴击出杯",
  ];
  const BAR_LEVELS = ["酒吧1", "酒吧2", "酒吧3", "酒吧4"];
  const EVENTS = ["销售员+", "点单员+", "调整+", "手速", "抗压+", "等餐+", "无冰日", "无糖日"];
  const DEVICE_ORDER = [
    "气泡水机", "软饮机", "封盖机", "咖啡机", "搅拌机", "破壁机", "冰淇淋机", "榨汁机",
    "清洗机", "保温箱", "制冰机", "蒸汽机", "电磁炉", "雪克杯", "切块机", "蛋卷机", "茶桶",
  ];
  const NIGHT_SHIFT = ["夜班偷懒", "夜班偷懒+", "夜班偷懒++"];

  const GIFT_ROUNDS = 20; // DayInfoUI.gd:172  cur_Gift = 20
  // 绿钞票（HomeMoney）结算：GameEndUI.gd Mult_Logic。地铁里倍率按人数查表，
  // 通关（GameOverType == 0）上限 ×3，未通关上限 ÷2。
  const REWARD_RATE_CLEAR = { 1: 2, 2: 1.5, 3: 1.1, 4: 0.8 }; // %
  const REWARD_RATE_FAIL = { 1: 1, 2: 0.75, 3: 0.55, 4: 0.4 };
  const OPEN_TIME = 11;
  const CLOSE_TIME = 20;
  const RANDOM_UPDATES = 8;
  const RANDOM_CHALLENGES = 7;
  const CHALLENGES_RANK1 = 3;
  const CHALLENGES_RANK2 = 2;

  // GDScript 里 bool("字符串") 只看是否非空；int("") 为 0
  const truthy = (s) => s !== "" && s !== null && s !== undefined && s !== false;
  const toInt = (s) => {
    const n = parseInt(s, 10);
    return Number.isNaN(n) ? 0 : n;
  };
  const removeFirst = (arr, v) => {
    const i = arr.indexOf(v);
    if (i >= 0) arr.splice(i, 1);
  };

  function createPredictor(data) {
    const sceneByKey = new Map(data.scenes.map((s) => [s.key, s]));
    const cardByKey = new Map(data.cards.map((c) => [c.key, c]));
    const formulaByKey = new Map(data.formulas.map((f) => [f.key, f]));
    const levelKeys = data.scenes.map((s) => s.key).filter((k) => !EXCLUDED_LEVELS.includes(k));
    const randomPool = data.cards
      .filter((c) => c.Rank === "T" && c.MainType === "0" && c.UnlockType === "-1")
      .map((c) => c.key);

    const cardInfo = (key) => {
      const c = cardByKey.get(key);
      return c ? { key, name: c.name, info: c.info, icon: c.icon || "" } : { key, name: key, info: "", icon: "" };
    };

    // _value = int(rate / 100 * 营业额)，达到上限所需的最小营业额
    function revenueForCap(cap, rate) {
      if (cap <= 0) return 0;
      let n = Math.ceil((cap * 100) / rate);
      while (n > 0 && Math.trunc((rate / 100) * (n - 1)) >= cap) n--;
      while (Math.trunc((rate / 100) * n) < cap) n++;
      return n;
    }
    function rewardOf(scene) {
      const max = toInt(scene.HomeMoneyMax);
      const rows = (table, cap) => [1, 2, 3, 4].map((players) => ({ players, rate: table[players], need: revenueForCap(cap, table[players]) }));
      const clearCap = max * 3;
      const failCap = Math.trunc(max / 2);
      return {
        max,
        clear: { cap: clearCap, rows: rows(REWARD_RATE_CLEAR, clearCap) },
        fail: { cap: failCap, rows: rows(REWARD_RATE_FAIL, failCap) },
      };
    }

    function seedOf(y, m, d) {
      return Number(String(y) + String(m) + String(d));
    }

    // 配方：复现 call_Formula_init / call_Menu_init
    // 关卡的候选配方：levelMenu 是能上菜单的饮品，extraMenu 是能上小料的配方
    function candidates(scene, devils) {
      const S = truthy(scene.S);
      const L = truthy(scene.L);
      const M = truthy(scene.M) || devils.includes("难度-小变中") || devils.includes("难度-新增鲜柠汁M");
      const sugar = truthy(scene.Sugar);

      const levelMenu = new Map();
      const extraMenu = new Map();
      for (const f of data.formulas) {
        if (f.Type.includes("CAN")) {
          for (const tag of f.Tag) {
            if (scene.Can.includes(tag) && !extraMenu.has(f.key)) extraMenu.set(f.key, f);
          }
        }
        for (const t of scene.Type) {
          if (!f.Type.includes(t)) continue;
          if (f.Tag.length && !f.Tag.every((x) => scene.Tag.includes(x))) continue;
          if (f.Machine.length && !f.Machine.every((x) => scene.Machine.includes(x))) continue;
          if (!(sugar || toInt(f.SugarType) === 0)) continue;
          if (!f.CupType || (S && f.CupType === "S") || (M && f.CupType === "M") || (L && f.CupType === "L")) {
            levelMenu.set(f.key, f);
          }
        }
      }

      return { levelMenu, extraMenu };
    }

    function pickMenu(scene, devils, r) {
      const { levelMenu, extraMenu } = candidates(scene, devils);
      const canPick = [];
      for (const [k, f] of levelMenu) {
        if (10 >= toInt(f.Rank) && !canPick.includes(k)) canPick.push(k);
      }
      let menuMax = toInt(scene.MenuMax);
      if (devils.includes("难度-菜单上限+1")) menuMax += 1;
      if (devils.includes("难度-菜单上限无限")) menuMax += 2;

      const menu = [];
      for (let i = 0; i < menuMax; i++) {
        const rr = r();
        if (!canPick.length) break;
        menu.push(canPick.splice(rr % canPick.length, 1)[0]);
      }
      const extraKeys = [...extraMenu.keys()];
      const extras = [];
      const extraMax = toInt(scene.ExtraMax);
      for (let i = 0; i < extraMax; i++) {
        const rr = r();
        if (extraKeys.length) extras.push(extraKeys.splice(rr % extraKeys.length, 1)[0]);
      }
      return { menu, extras };
    }

    function predict(y, m, d) {
      const seed = seedOf(y, m, d);
      const rng = new PCG32(seed);
      const r = () => rng.next();

      // 1. 关卡
      const level = levelKeys[r() % levelKeys.length];
      const variant = LEVEL_TYPE_ARRAY.includes(level) ? (r() % 4) + 1 : 0;
      const scene = sceneByKey.get(level);

      // 2. 难度词条 + 事件（call_Challenge_Set）
      const devils = scene.DevilList.slice();
      const addedDevils = [];
      if (EARLY_LEVELS.includes(level)) {
        const arr = OLD_DEVILS.slice();
        for (const dv of scene.DevilList) removeFirst(arr, dv);
        const pick = arr[r() % arr.length];
        devils.push(pick);
        addedDevils.push(pick);
      }
      const pool = NEW_DEVILS.slice();
      for (const x of ["难度-虫虫", "难度-设备故障", "难度-每日随机停电", "难度-大瓶顾客"]) {
        if (!devils.includes(x)) pool.push(x);
      }
      if (BAR_LEVELS.includes(level)) removeFirst(pool, "难度-大瓶顾客");
      const newDevil = pool[r() % pool.length];
      devils.push(newDevil);
      addedDevils.push(newDevil);
      const event = EVENTS[r() % EVENTS.length];

      // 3. 高峰时段
      const peak = OPEN_TIME + (r() % (CLOSE_TIME - OPEN_TIME));

      // 4. 预发升级：设备升级 + 垃圾桶/杯架 + 新增桌台 + 8 次随机
      const deviceCards = [];
      for (const dev of DEVICE_ORDER) {
        if (scene.Machine.includes(dev)) deviceCards.push(dev + "升级+");
      }
      deviceCards.push("垃圾桶升级+", "杯架升级+");
      if (scene.Machine.includes("果糖机")) deviceCards.push("果糖机升级+");

      const updates = deviceCards.concat(["新增桌台"]);
      const pickList = randomPool.slice();
      const draws = [];
      for (let i = 0; i < RANDOM_UPDATES; i++) {
        const pick = pickList[r() % pickList.length];
        if (!updates.includes(pick)) {
          updates.push(pick);
          draws.push({ pick, result: "new" });
          if (pick === "自检狂") removeFirst(pickList, pick);
        } else {
          const plus = cardByKey.get(pick + "+");
          if (plus && plus.UnlockValue === pick && plus.UnlockType === "升级") {
            removeFirst(updates, pick);
            updates.push(pick + "+");
            removeFirst(pickList, pick);
            draws.push({ pick, result: "upgrade" });
          } else {
            draws.push({ pick, result: "dup" });
          }
        }
      }

      // 5. 代价：按 Rank 分档后各抽 3 / 2 / 2 个
      const lists = { 1: [], 2: [], 3: [] };
      const noPunctual = devils.includes("难度-极限出杯");
      for (const c of data.challenges) {
        if (noPunctual && (c.key === "准时承诺" || c.key === "准时承诺+")) continue;
        if (NIGHT_SHIFT.includes(c.key)) continue;
        const rank = toInt(c.Rank);
        if (lists[rank] && !lists[rank].includes(c.key)) lists[rank].push(c.key);
      }
      const challengeMap = new Map();
      for (let i = 0; i < RANDOM_CHALLENGES; i++) {
        const rr = r();
        const rank = i < CHALLENGES_RANK1 ? 1 : i < CHALLENGES_RANK1 + CHALLENGES_RANK2 ? 2 : 3;
        const list = lists[rank];
        challengeMap.set(list[rr % list.length], rank);
      }
      const challenges = [...challengeMap].map(([key, rank]) => {
        const c = data.challenges.find((x) => x.key === key);
        return { key, rank, name: c.name, info: c.info, icon: c.icon || "" };
      });

      // 6. 配方
      const { menu, extras } = pickMenu(scene, devils, r);
      const formulaName = (k) => {
        const f = formulaByKey.get(k);
        return f ? Object.assign({ rank: toInt(f.Rank) }, f) : { key: k, name: k, rank: 0 };
      };

      const ev = data.events[event] || { name: event, info: "" };
      return {
        date: { y, m, d },
        seed,
        level,
        variant,
        scene: {
          funds: toInt(scene.Funds) * 10,
          rent: toInt(scene.Rent) * 10,
          menuMax: toInt(scene.MenuMax),
          extraMax: toInt(scene.ExtraMax),
          machines: scene.Machine,
          season: scene.Season,
        },
        reward: rewardOf(scene),
        devils: devils.map((k) => ({
          key: k,
          name: k.replace(/^难度-/, ""),
          info: data.devils[k] || "",
          added: addedDevils.includes(k),
        })),
        event: { key: event, name: ev.name, info: ev.info },
        peak,
        deviceCards: deviceCards.map(cardInfo),
        table: cardInfo("新增桌台"),
        randomCards: draws,
        finalCards: updates.map(cardInfo),
        challenges,
        menu: menu.map(formulaName),
        extras: extras.map(formulaName),
        rngAfter: rng, // 关卡生成完后的随机数状态，选卡模拟从这里接着抽（不要直接改它，用 clone()）
      };
    }

    // ---- 20 轮选卡 ----
    // 复现 Card.call_new_Reward（候选池和权重）和 RewardUI._RandomList（加权不放回抽 3 张）
    const rankIdx = (r) => (/^[1-9]$/.test(r) ? parseInt(r, 10) : 0);

    function rewardPool(owned, sceneKey) {
      const machines = sceneByKey.get(sceneKey).Machine;
      const counts = new Array(10).fill(0);
      for (const name of owned) {
        const c = cardByKey.get(name);
        if (!c) continue;
        const base = c.UnlockType === "升级" ? 3 : 1;
        counts[rankIdx(c.Rank)] += base;
        if (c.UnlockType === "条件" && c.Rank !== c.SpecialAni) counts[rankIdx(c.SpecialAni)] += base;
      }
      counts[0] = 0;
      const ownedSet = new Set(owned);
      const pool = [];
      for (const c of data.cards) {
        if (c.MainType !== "1") continue;
        if (ownedSet.has(c.key) || ownedSet.has(c.key + "+")) continue;
        switch (c.UnlockType) {
          case "条件": {
            const n1 = counts[rankIdx(c.Rank)];
            const n2 = counts[rankIdx(c.SpecialAni)];
            if (c.Rank === c.SpecialAni) {
              if (n1 > 1) pool.push({ key: c.key, weight: Math.min(n1, 4) });
            } else if (n1 > 0 && n2 > 0) {
              pool.push({ key: c.key, weight: Math.min(n1 + n2, 4) });
            }
            break;
          }
          case "升级":
            if (ownedSet.has(c.UnlockValue)) pool.push({ key: c.key, weight: 2 });
            break;
          case "设备":
            if (machines.includes(c.UnlockValue)) pool.push({ key: c.key, weight: 2 });
            break;
          case "关闭":
          case "EGG":
          case "有小料": // 依赖 cur_Extra，MainType 1 里没有这类卡
            break;
          default:
            pool.push({ key: c.key, weight: 2 });
        }
      }
      return pool;
    }

    // rng 会被推进（每轮固定消耗 3 个 randi，候选池大于 2 张时）
    function drawThree(pool, rng) {
      const left = pool.slice();
      let total = left.reduce((a, e) => a + e.weight, 0);
      const out = [];
      if (left.length > 2) {
        for (let i = 0; i < 3; i++) {
          let rand = rng.next() % total;
          for (let j = 0; j < left.length; j++) {
            if (rand > left[j].weight) {
              rand -= left[j].weight;
            } else {
              out.push(left[j]);
              total -= left[j].weight;
              left.splice(j, 1);
              break;
            }
          }
        }
      }
      return out;
    }

    function applyPick(owned, key) {
      const c = cardByKey.get(key);
      const next = owned.slice();
      if (c && c.UnlockType === "升级" && next.includes(c.UnlockValue)) removeFirst(next, c.UnlockValue);
      next.push(key);
      return next;
    }

    const cardView = (e) => {
      const c = cardByKey.get(e.key) || {};
      return { key: e.key, name: c.name || e.key, info: c.info || "", icon: c.icon || "", rank: c.Rank || "", weight: e.weight, upgrade: c.UnlockType === "升级" ? c.UnlockValue : "" };
    };

    /*
     * 按 steps 重放选卡过程。steps 里每项是 0/1/2（选第几张）或 "r"（花钱重抽）。
     */
    function simulate(pred, steps) {
      let owned = pred.finalCards.map((c) => c.key);
      const rng = pred.rngAfter.clone();
      const history = [];
      let round = 0;
      let rerolls = 0;
      let spent = 0; // 重抽累计花费，不能超过当日起始资金
      let totalRerolls = 0;
      const budget = pred.scene.funds;
      const nextCost = () => Math.trunc((rerolls + 1) * 0.03 * (budget + 1000));
      let cands = drawThree(rewardPool(owned, pred.level), rng);
      for (const t of steps) {
        if (round >= GIFT_ROUNDS) break;
        if (t === "r") {
          const cost = nextCost();
          if (spent + cost > budget) break; // 钱不够，这一步无效
          spent += cost;
          rerolls++;
          totalRerolls++;
          cands = drawThree(rewardPool(owned, pred.level), rng);
        } else {
          const e = cands[t];
          if (!e) break;
          history.push(Object.assign(cardView(e), { round: round + 1, rerolls }));
          owned = applyPick(owned, e.key);
          round++;
          rerolls = 0;
          if (round < GIFT_ROUNDS) cands = drawThree(rewardPool(owned, pred.level), rng);
          else cands = [];
        }
      }
      const finished = round >= GIFT_ROUNDS;
      const view = cands.map((e) => {
        const view1 = cardView(e);
        if (!finished) {
          // 预览：选它之后下一轮会出现什么
          const r2 = rng.clone();
          const o2 = applyPick(owned, e.key);
          view1.next = round + 1 < GIFT_ROUNDS ? drawThree(rewardPool(o2, pred.level), r2).map(cardView) : [];
        }
        return view1;
      });
      return {
        round: round + 1,
        rounds: GIFT_ROUNDS,
        finished,
        history,
        cands: view,
        rerolls,
        rerollCost: nextCost(),
        spent,
        budget,
        totalRerolls,
        canReroll: !finished && cands.length > 0 && spent + nextCost() <= budget,
        owned: owned.map((k) => cardView({ key: k, weight: 0 })),
        ownedKeys: owned,
      };
    }

    // 一个关卡的全部配方（固定关卡页用，不过滤 Rank）：menu = cur_LevelMenu，extras = cur_ExtraMenu（OrderLogic.gd:111-181）
    function levelPool(sceneKey) {
      const scene = sceneByKey.get(sceneKey);
      if (!scene) return null;
      const { levelMenu, extraMenu } = candidates(scene, []);
      const withRank = (f) => Object.assign({ rank: toInt(f.Rank) }, f);
      return { scene, menu: [...levelMenu.values()].map(withRank), extras: [...extraMenu.values()].map(withRank) };
    }

    return { levelPool, predict, seedOf, simulate, applyPick, rewardPool, drawThree, cardByKey };
  }

  const api = { PCG32, createPredictor, GIFT_ROUNDS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SubwayPredictor = api;
})(typeof window !== "undefined" ? window : globalThis);
