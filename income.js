/*
 * 地铁金额计算器：对一套卡组逐杯推演毛收入（售价 + 小费），算出累计到满额营业额需要多少杯。
 *
 * 单杯结算复刻 decompiled/NPC_Rigid.gd 的 _sell_logic（行号写在每一项旁边）。
 * 随机量（暴击、取票器、点了哪一杯）一律取期望，所以结果是确定的。
 *
 * 默认假设（设计文档 docs/income-calculator-design.md §2）：
 *   100% 完美、100% 快出、出杯员压力 0、1 人（return_Multiplayer() = 2）、天数 7、
 *   订单号 = 当天第几杯、菜单里每种饮品概率相同。
 *
 * 浏览器和 Node 都能加载。
 */
(function (root) {
  "use strict";

  const DAY = 7; // SubStation.gd:1050  GameLogic.cur_Day = 7
  const MAX_CUPS = 3000;
  const OPEN_HOURS = 9; // 营业 11:00-20:00（predictor.js 的 OPEN_TIME / CLOSE_TIME）
  // GameLogic.gd:1869-1889 连击上限：99 + 取票器 + 每张相关卡 100
  const COMBO_CAP_CARDS = ["连击达人", "飞来横财", "准时达", "极限手段", "冰点连击", "爆炸灯笼", "跳跃连击", "高强链接"];

  // ---- 卡牌分类（页面上的"计入 / 未计入"名单） ----
  const UNSUPPORTED = {
    事不宜迟: "依赖订单剩余时间比例", 绝对极限new: "依赖订单剩余时间比例", 慢工细活new: "依赖订单剩余时间",
    图穷匕见: "依赖订单剩余时间", 免洗消毒: "只在开店前生效", 值夜班: "只在关店后生效",
    时间管理: "依赖队列里比自己小的未完成订单数", 饥饿营销new: "依赖未完成订单数", 圆顶杯盖: "依赖订单号与最小订单号之差",
    品牌商标: "依赖队列状态", 乱序叫号: "依赖上一单号关系",
    管吃饱: "依赖小料", 大满贯: "依赖小料", 来者不拒new: "依赖小料",
    消灾替身: "需要点单员高压点单，未建模",
  };
  // 在"无压力 + 全快出 + 顺序出杯"的默认状态下贡献为 0 或不满足条件
  const INACTIVE = {
    平稳心电new: "要求不快出、不跳单、不极限，默认全快出，不生效",
    暴力营销: "按出杯员压力计，压力为 0 时贡献 0", 排班表: "按出杯员压力计，压力为 0 时贡献 0",
    肾上腺素new: "按出杯员压力计，压力为 0 时贡献 0", 超负荷小窝: "要求压力为负，压力为 0 时不生效",
  };
  const NEED_JUMP = ["吸管", "杯套", "好运锦鲤", "连续跳票", "VIP服务", "跳跃连击"];
  const NEED_SLOW = ["灭蚊灯", "极限加价", "极限手段", "时间沙漏", "心理战术", "泄压急救", "极限榨取"];
  const NEED_HIGH = ["勉强微笑", "外放音响", "招财猫", "压力山大", "风驰电掣"];
  const MODELED = new Set([
    "连击达人", "畅饮爽", "坐地起价", "小费纸巾", "延时抹布", "速销冠军", "网红爆款", "高速反应", "洗脑钢刷", "冰点连击", "包罗万象",
    "七分糖", "透心凉", "福气到", "纸扇", "完美碧玉", "爆炸灯笼", "发财鞭炮", "捡来好运", "幸运结", "喜庆窗花", "命运之愿", "连串铜币",
    "慷慨花环", "拒绝找零", "好评如潮", "营业执照", "内卷饭碗", "杂物篮", "流浪捐助箱", "零花钱", "照片墙", "猪猪罐", "飞来横财",
    "完美一天", "快乐心情", "取票器", "准时达", "永生花", "高强链接", "平行时间", "虚假单号", "精神寄托new",
  ].concat(NEED_JUMP, NEED_SLOW, NEED_HIGH));

  const baseName = (key) => key.replace(/\+$/, "");

  // GameLogic.return_Multiplayer()：卡牌数值倍率，按人数 1 / 2 / 3 / 4 人 = 2 / 1.5 / 1.2 / 1
  const PLAYER_M = { 1: 2, 2: 1.5, 3: 1.2, 4: 1 };

  function createIncome(data) {
    const cardByKey = new Map(data.cards.map((c) => [c.key, c]));

    // 把拥有的卡整理成数值表。lv(b)：0 没有，1 基础版，2 升级版；pk(b, x, y)：按版本取值
    function buildK(owned) {
      const set = new Set(owned);
      const lv = (b) => (set.has(b) ? 1 : set.has(b + "+") ? 2 : 0);
      const pk = (b, x, y) => { const l = lv(b); return l === 1 ? x : l === 2 ? y : 0; };
      const K = {
        lianji: lv("连击达人") > 0,
        changyin: pk("畅饮爽", 0.5, 1.5),
        zuodi: pk("坐地起价", 1, 2),
        tissue: pk("小费纸巾", 0.75, 2.25),
        yanshi: pk("延时抹布", 15, 45),
        suxiao: lv("速销冠军") > 0,
        wanghong: pk("网红爆款", 0.1, 0.2),
        gaosu: lv("高速反应") > 0,
        xinao: pk("洗脑钢刷", 0.05, 0.15),
        mosquito: pk("灭蚊灯", 15, 45),
        jixianjiajia: pk("极限加价", 0.03, 0.09),
        jixianshouduan: lv("极限手段") > 0,
        lianTiao: lv("连续跳票") > 0,
        vip: lv("VIP服务") > 0,
        xiguan: pk("吸管", 0.1, 0.3),
        beitao: pk("杯套", 1, 3),
        bingdian: lv("冰点连击") > 0,
        baoluo: pk("包罗万象", 0.2, 0.4),
        fuqi: pk("福气到", 20, 40),
        zhishan: pk("纸扇", 1, 3),
        biyu: pk("完美碧玉", 1, 3),
        denglong: lv("爆炸灯笼") > 0,
        bianpao: pk("发财鞭炮", 0.3, 0.6),
        jianlai: lv("捡来好运") > 0,
        xingyunjie: lv("幸运结") > 0,
        chuanghua: pk("喜庆窗花", 0.1, 0.3),
        mingyun: lv("命运之愿") > 0,
        tongbi: pk("连串铜币", 0.2, 0.4),
        qian: pk("勉强微笑", 1, 3),
        huahuan: pk("慷慨花环", 1, 2),
        jujue: lv("拒绝找零") > 0,
        haoping: pk("好评如潮", 0.15, 0.3),
        shalou: pk("时间沙漏", 0.75, 2.25),
        xinli: pk("心理战术", 0.15, 0.3),
        yingye: pk("营业执照", 0.25, 0.5),
        neijuan: pk("内卷饭碗", 0.2, 0.4),
        zawu: pk("杂物篮", 1, 3),
        liulang: pk("流浪捐助箱", 0.1, 0.3),
        fengchi: lv("风驰电掣") > 0,
        waifang: pk("外放音响", 0.2, 0.4),
        zhaocai: pk("招财猫", 0.15, 0.45),
        yali: lv("压力山大") > 0,
        linghua: pk("零花钱", 0.02, 0.06),
        zhaopian: pk("照片墙", 0.015, 0.045),
        zhu: pk("猪猪罐", 0.01, 0.02),
        hengcai: lv("飞来横财") > 0,
        xieya: lv("泄压急救") > 0,
        wanmei: lv("完美一天") > 0,
        qifen: pk("七分糖", 50, 100), // NPC_Rigid.gd:3900-3911 带糖的杯子基础小费 +50 / +100
        qifenPlus: lv("七分糖") === 2,
        touxin: pk("透心凉", 50, 100), // NPC_Rigid.gd:3920-3931 带冰的杯子基础小费 +50 / +100
        touxinPlus: lv("透心凉") === 2,
        happy: lv("快乐心情") > 0,
        jinli: lv("好运锦鲤") > 0,
        zhaqu: lv("极限榨取") > 0,
        // ---- 连击 / 状态 ----
        zhunshi: lv("准时达") > 0,
        tiaoyue: lv("跳跃连击") > 0,
        qupiao: lv("取票器"), // 1：每次 1/3 概率 +1；2：必定 +1
        yongsheng: pk("永生花", 100, 200), // GameUI.gd:1099-1102 地铁关卡初始连击
        qiqiu: lv("气球") === 2 ? 50 : 0, // GameUI.gd:1120 气球+ 开店 +50
        parallel: lv("平行时间") > 0,
        fake: lv("虚假单号") > 0,
        high: lv("精神寄托new") > 0, // Player.gd:833 压力 0 时同时算高压
      };
      K.comboCap = 99 + pk("取票器", 50, 100) + 100 * COMBO_CAP_CARDS.filter((b) => set.has(b)).length;
      return K;
    }

    // 单杯收入，复刻 NPC_Rigid.gd:_sell_logic。crit = 这一杯是否暴击。返回 [pay, tip]（已取整）
    function cupValue(K, M, drink, s, crit) {
      let base = drink.price, bm = 1, pm = 0, tm = 1, tip = 0, cm = 1, tbm = 0.2;
      const { combo, k, ord } = s, rank = drink.rank;
      const curCri = s.criBefore + (crit ? 1 : 0); // cur_Cri 在 4708 先 +1 再被后面的卡读取

      if (K.lianji && combo > 1) base += combo * 0.5 * M; // 3894-3898
      bm += K.changyin * DAY; // 3941-3946
      base += K.zuodi * ord * M; // 3955-3962
      tm += K.tissue * DAY; // 3963-3970

      // 快出（默认全部快出）4015-4192
      base += K.yanshi; // 4051-4056
      if (K.suxiao && s.quickBefore > 0) bm += s.quickBefore * 0.2 * M; // 4057-4062（cur_Quick - 1）
      bm += K.wanghong * s.sameBefore * M; // 4063-4072
      if (K.gaosu) pm += 0.1 * s.quickly * M; // 4074-4083（cur_Quickly 已 +1）
      bm += K.xinao * ord * M; // 4096-4103
      // 极限（只有平行时间才会触发）4193-4278
      if (s.slow) {
        base += K.mosquito; // 4219-4224
        pm += K.jixianjiajia * s.nearly * M; // 4233-4242
        if (K.jixianshouduan) bm += combo * 0.05 * M; // 4251-4253
      }
      // 跳单（只有跳单词条日）4291-4409
      if (s.jump) {
        if (K.lianTiao && s.skipRun > 0) pm += s.skipRun * 0.15 * M; // 4368-4373
        if (K.vip) pm += s.nearly * 0.1 * M; // 4376-4379
        tm += K.xiguan * ord * M; // 4446-4455（完美杯）
        tm += K.beitao * rank; // 4456-4463
      }
      if (K.bingdian) tm += combo * 0.05 * M; // 4486-4492（无压力）
      bm += K.baoluo * s.diffTerm * M; // 4522-4529

      // 暴击 4539-4802
      if (K.denglong) cm += combo * 0.1 * M; // 4640-4644
      cm += K.biyu * rank; // 4603-4612
      if (crit) {
        cm += K.bianpao * s.justTerm * M; // 4713-4723（连续暴击 > 1 时）
        if (K.jianlai) base += 2 * curCri * M; // 4725-4728
        if (K.xingyunjie) cm += 15; // 4729-4733（快出）
        cm += K.chuanghua * ord * M; // 4734-4743
        if (K.mingyun) cm += 0.1 * curCri * M; // 4758-4762
        cm += K.tongbi * curCri * M; // 4774-4783
      }

      // 小费 4924-5071
      if (s.high) tm += K.qian * DAY; // 4924-4937
      tip += K.qifen * drink.pSugar + K.touxin * drink.pIce; // 3900-3931（期望：这一杯带糖 / 带冰的概率）
      tip += K.huahuan * ord * M; // 4949-4957
      if (K.jujue) tip += curCri * 3 * M; // 4959-4962
      tm += K.haoping * k * M; // 4969-4976（cur_Perfect = k）
      if (s.slow) {
        bm += K.shalou * DAY; // 4977-4986
        bm += K.xinli * s.nearly * M; // 4987-4995
      }
      tbm += K.yingye; // 5006-5010
      if (K.happy && s.elapsed > 0.5) tm += 3 * s.elapsed; // 5031-5035 压力全程为 0：CurTime - AddPressTime = 开店后经过的小时数
      tbm += K.neijuan; // 5050-5055（无压力）
      tm += K.zawu * rank; // 5056-5063
      tm += K.liulang * ord * M; // 5064-5071
      if (s.high) { // 5072-5099（高压，仅精神寄托new）
        if (K.fengchi) pm = ord * 0.1 * M; // 5076-5080 注意是赋值，会覆盖前面累计的总售价倍率
        tbm += K.waifang; // 5081-5086
        tm += K.zhaocai * k * M; // 5087-5095
        if (K.yali) bm += k * 0.2 * M; // 5096-5099
      }
      tm += K.linghua * combo * M; // 5112-5117
      bm += K.zhaopian * combo * M; // 5119-5124
      if (combo > 1) {
        pm += K.zhu * combo * M; // 5125-5134
        if (K.hengcai) tip += combo * 0.75 * M; // 5135-5138
      }
      if (s.slow && K.xieya) pm += s.nearly * 0.05 * M; // 5188-5191
      if (K.wanmei) { bm += 0.15 * tm; tm += 0.15 * bm; } // 5221-5225 顺序有影响
      if (K.jinli && crit && s.jump) pm += 0.1 * (cm - 1); // 5234-5238
      if (s.slow && K.zhaqu) pm += 0.1 * tm; // 5239-5243

      // 汇总 5251-5277
      let pay = base;
      tip += Math.max(1, pay * tbm);
      if (tm < 0) tm = 0;
      if (pm < 0) pm = 0;
      if (bm < 0) bm = 0;
      tip *= tm + pm;
      const criPay = crit ? pay * (cm + pm) : 0;
      pay = pay * (bm + pm) + criPay;
      return [Math.trunc(pay), Math.trunc(tip)]; // 5413-5414
    }

    // 这一杯带冰 / 带糖的概率（七分糖、透心凉用）。杯子里有没有冰 / 糖是出杯员做出来的（DrinkCup.HasIce / SugarType），
    // 默认出杯员 100% 照订单做；「+」版本验杯时不再要求冰 / 糖和订单一致（OrderLogic.gd:1592-1613、1622、1893-1910），
    // 所以默认出杯员能加就加，带冰 / 带糖的概率取 1
    function iceProb(f, machines, plus, event) {
      const has = (m) => machines.includes(m);
      const can = f.can || [];
      const ib = f.iceBreak || 0;
      if (ib === 5) return 0; // 去冰：杯里没有冰块
      const canCold = (ib >= 1 && ib <= 4) || f.finish === "冰" || f.finish === "沙冰" || (has("制冰机") && can.includes("冰"));
      if (plus || event === "加冰日") return canCold ? 1 : 0; // 加冰日：订单温度被改成冰（OrderLogic.gd:603-624）
      if (ib === 1) return 1; // 粗冰 / 细冰：温度只有冰这一种选择（OrderLogic.gd:529-535）
      // 订单温度在可选温度里等概率抽（OrderLogic.gd:529-581），冰类温度的杯子才带冰
      const cold = canCold ? 1 : 0;
      const hot = f.finish === "热" || (has("蒸汽机") && can.includes("热")) ? 1 : 0;
      const normal = ib >= 2 ? (has("制冰机") && can.includes("常温") ? 1 : 0)
        : (f.finish === "常温" || (has("蒸汽机") && has("制冰机") && can.includes("常温")) ? 1 : 0);
      const n = cold + hot + normal;
      return n ? cold / n : 0;
    }
    function sugarProb(f, plus, event) {
      if (!(Number(f.SugarType) > 0)) return 0; // 配方不能加糖
      if (event === "加糖日" || plus) return 1;
      if (event === "无糖日") return 0;
      // 订单要不要糖：NPCConfig 里 NeedSugar 多为 50%；AnySugar 的顾客在可加糖的饮品上是 1/2 ~ 2/3。取 1/2
      return 0.5;
    }

    function gatesOf(pred) {
      const has = (k) => pred.devils.some((d) => d.key === k);
      return { quick: has("难度-快速出杯"), extreme: has("难度-极限出杯"), jump: has("难度-跳单出杯"), crit: has("难度-暴击出杯") };
    }

    function classify(owned, K, gate) {
      const out = { active: [], inactive: [], unsupported: [] };
      const seen = new Set();
      for (const key of owned) {
        const c = cardByKey.get(key);
        if (!c || c.MainType !== "1") continue; // 设备升级等基础卡不影响单杯收入
        const b = baseName(key);
        if (seen.has(b)) continue;
        seen.add(b);
        const item = { key, name: c.name, icon: c.icon || "" };
        if (UNSUPPORTED[b]) out.unsupported.push(Object.assign(item, { why: UNSUPPORTED[b] }));
        else if (INACTIVE[b]) out.inactive.push(Object.assign(item, { why: INACTIVE[b] }));
        else if (NEED_JUMP.includes(b) && !gate.jump) out.inactive.push(Object.assign(item, { why: "没有跳单出杯词条，默认顺序出杯，没有跳单" }));
        else if (NEED_SLOW.includes(b) && !K.parallel) out.inactive.push(Object.assign(item, { why: "默认全部快出，没有平行时间就不会触发极限出杯" }));
        else if (NEED_HIGH.includes(b) && !K.high) out.inactive.push(Object.assign(item, { why: "要求出杯员高压，默认压力为 0（有精神寄托new 才会算高压）" }));
        else if (MODELED.has(b)) out.active.push(item);
        else out.inactive.push(Object.assign(item, { why: "不影响单杯收入" }));
      }
      return out;
    }

    /*
     * pred：predict() 的结果（用到 menu、devils、reward）。ownedKeys：当前卡组。
     * opts：{ players（1~4，默认 1）, target, maxCups, multiplayer, forceJump }。forceJump：没有「跳单出杯」词条时也按全部跳单出杯计算（选卡优化里勾选了跳跃连击）。人数决定卡牌数值倍率 M（GameLogic.return_Multiplayer）和默认的满额目标。
     */
    function simulateIncome(pred, ownedKeys, opts) {
      opts = opts || {};
      const players = opts.players || 1;
      const M = opts.multiplayer != null ? opts.multiplayer : PLAYER_M[players]; // return_Multiplayer()
      const target = opts.target != null ? opts.target : pred.reward.clear.rows[players - 1].need;
      const maxCups = opts.maxCups || MAX_CUPS;
      const gate = gatesOf(pred);
      const forcedJump = !!opts.forceJump && !gate.jump;
      if (opts.forceJump) gate.jump = true;
      const K = buildK(ownedKeys);
      const machines = (pred.scene && pred.scene.machines) || [];
      const event = pred.event && pred.event.key;
      const drinks = pred.menu.map((f) => ({
        price: f.price, rank: f.rank,
        pIce: K.touxin ? iceProb(f, machines, K.touxinPlus, event) : 0,
        pSugar: K.qifen ? sugarProb(f, K.qifenPlus, event) : 0,
      }));
      const N = drinks.length;
      const cls = classify(ownedKeys, K, gate);
      // 基础连击 = 开局连击（永生花、气球+，GameUI.gd:1097-1133），取票器的随机 +1 不计；最大连击 = 上限（GameLogic.gd:1869-1891）
      const comboBase = Math.min(K.comboCap, K.yongsheng + K.qiqiu);
      const result = { target, maxCups, gate, forcedJump, comboBase, comboMax: K.comboCap, cards: cls, cups: null, reached: false, total: 0, samples: [], note: "" };
      if (!N) { result.note = "菜单为空"; return result; }

      const slow = K.parallel; // IsSlow：默认全部快出，只有平行时间才会同时触发极限出杯
      if (gate.extreme && !K.parallel) { result.note = "今天要求极限出杯，但没有「平行时间」，快出和极限出杯互斥，无法达成"; result.impossible = true; return result; }

      const run = (fixedN) => {
      const res = { samples: [], cups: null, reached: false, total: 0 };
      // 状态（期望值）
      let combo = 0;
      const addCombo = (n) => { // GameLogic.gd:1856-1891
        combo += n;
        if (n > 0) combo += K.qupiao === 1 ? 1 / 3 : K.qupiao === 2 ? 1 : 0;
        if (combo > K.comboCap) combo = K.comboCap;
      };
      const start = K.yongsheng + K.qiqiu; // GameUI.gd:1097-1133
      if (start > 0) addCombo(start);
      const quickPreset = gate.quick ? 50 : 0; // GameUI.gd:1103-1118
      const nearlyPreset = gate.extreme ? 50 : 0;
      let criBefore = gate.crit ? 50 : 0;
      let streak = gate.crit ? 50 : 0; // Day_JustCri 的期望
      let streak0 = gate.crit ? 0 : 1; // Day_JustCri 为 0 的概率
      let total = 0;
      const sampleAt = new Set([1, 10, 100, 500, 1000]);
      const limit = fixedN || maxCups;

      for (let k = 1; k <= limit; k++) {
        const jump = gate.jump && k >= 2;
        const ord = K.fake ? 2 * k : k; // OrderLogic.gd:847 OrderCount += 1 + _PLUS
        const broken = jump && !K.tiaoyue; // NPC_Rigid.gd:3081-3089 跳单的完美杯在结算前断连击
        const q = Math.min(1, Math.max(0, (5 + K.fuqi + K.zhishan * k * M) / 100));
        const pSame = N > 1 ? 1 / N : 1;
        const s = {
          k, ord, jump, slow,
          elapsed: fixedN ? (OPEN_HOURS * k) / fixedN : 0,
          high: K.high,
          combo: broken ? 0 : combo,
          criBefore,
          justTerm: streak + 1 - streak0, // E[(连续暴击数 + 1) × 1{此前已连续暴击}]
          quickBefore: quickPreset + (k - 1),
          quickly: quickPreset + k,
          nearly: slow ? nearlyPreset + k : nearlyPreset,
          skipRun: jump ? k - 2 : 0, // 4369：abs(Day_JustJump) - 1，第 1 杯不是跳单会把它清零
          sameBefore: k >= 2 ? (k - 2) * pSame : 0,
          diffTerm: k >= 2 ? (1 - pSame) * ((k - 2) * (1 - pSame) + 1) : 0, // 只有和上一杯不同才加成
        };
        const zero = (gate.jump && k === 1); // 第 1 杯没有其它单可跳
        let income = 0;
        if (!zero) {
          for (const d of drinks) {
            const [pc, tc] = cupValue(K, M, d, s, true);
            if (gate.crit) { income += q * (pc + tc); continue; } // 4807：不暴击则 _TotalCheck = false
            const [pn, tn] = cupValue(K, M, d, s, false);
            income += (1 - q) * (pn + tn) + q * (pc + tc);
          }
          income /= N;
        }
        total += income;
        if (sampleAt.has(k)) res.samples.push({ k, income, total });

        // 更新状态（call_combo 在结算之后 5436）
        if (!broken) {
          addCombo(1 + (K.zhunshi ? 1 : 0) + (jump && K.tiaoyue ? 1 : 0)); // 3069 / 4182 / 4331
        } else {
          combo = 0;
        }
        streak = q * (streak + 1);
        streak0 = 1 - q;
        criBefore += q;

        if (!fixedN && total >= target) {
          res.cups = k; res.reached = true; res.total = total; res.avg = total / k;
          return res;
        }
      }
      res.total = total;
      res.avg = total / limit;
      if (fixedN && total >= target) { res.cups = fixedN; res.reached = true; }
      return res;
      };

      // 快乐心情按开店后经过的时间加成，需要知道一天总共出几杯：设顾客在营业时间内均匀分布，
      // 找最小的总杯数 N，使「第 k 杯发生在 k/N × 营业时长」时的累计收入达到目标
      if (K.happy) {
        result.happy = true;
        const top = run(maxCups);
        if (!top.reached) return Object.assign(result, top);
        let lo = 1, hi = maxCups;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (run(mid).reached) hi = mid; else lo = mid + 1;
        }
        return Object.assign(result, run(lo));
      }
      return Object.assign(result, run(0));
    }

    return { simulateIncome };
  }

  const api = { createIncome, MAX_CUPS, PLAYER_M };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SubwayIncome = api;
})(typeof window !== "undefined" ? window : globalThis);
