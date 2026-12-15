/*
 * 地铁「指定」模式选卡优化：给定日期（predict 的结果）和必备卡，搜出 20 轮选卡 + 重抽的方案。
 *
 * 候选和随机数序列用 predictor.js 的 rewardPool / drawThree 逐轮重放，卡组好坏用 income.js 的
 * simulateIncome（到满额需要的杯数，越少越好）。
 *
 * 做法：按轮次做束搜索。每个节点 = 一个已选的卡组 + 随机数位置 + 已花的重抽资金。
 *   - 每个节点展开：本轮选 0/1/2，或先重抽 k 次再选（k 受资金限制，和 predictor.simulate 的计费一致）
 *   - 同一个卡组 + 同一个随机数位置只留花钱最少的
 *   - 剪枝：还差 m 张必备卡（含升级卡需要的基础卡）而剩余轮数不足 m 的直接丢掉
 *   - 分层保留：按「还差几张必备卡」和「重抽资金用了多少」分组，每组各留前若干个，
 *     防止必备卡路线和省钱路线被短期收益高的路线挤掉
 *
 * 这是启发式搜索，不保证全局最优：评估用的是「当前卡组」的收益，对要攒够同类卡才有用的
 * 条件卡、以及 income.js 未计入的卡（页面的「未计入」列表），会被低估。
 *
 * 浏览器和 Node 都能加载。
 */
(function (root) {
  "use strict";

  const SKIP_TYPES = ["关闭", "EGG", "有小料"]; // 有小料：MainType 1 里没有这类卡，保险起见不列
  const MAX_CUPS = 3000;
  const BUCKETS = 4; // 重抽资金分成几档

  function createOptimizer(data, P, I) {
    const { rewardPool, drawThree, applyPick, cardByKey } = P;
    const ROUNDS = P.GIFT_ROUNDS || 20;

    const view = (key) => {
      const c = cardByKey.get(key) || {};
      const inf = P.infoOf(key);
      return {
        key,
        name: c.name || key,
        icon: c.icon || "",
        info: inf.info,
        byPlayers: inf.byPlayers,
        rank: c.Rank || "",
        special: c.SpecialAni && c.SpecialAni !== "0" ? c.SpecialAni : "",
        type: c.UnlockType || "",
        base: c.UnlockType === "升级" ? c.UnlockValue : "",
      };
    };

    // 这一天 20 轮选卡里理论上可能出现的卡（不含开局已有的）
    function eligibleCards(pred) {
      const have = new Set(pred.finalCards.map((c) => c.key));
      return data.cards
        .filter((c) => c.MainType === "1" && !SKIP_TYPES.includes(c.UnlockType) && !have.has(c.key))
        .filter((c) => c.UnlockType !== "设备" || pred.scene.machines.includes(c.UnlockValue))
        .map((c) => view(c.key));
    }

    // 拥有 key，或者已经把它升级成了 key+，都算满足
    function satisfied(ownedSet, key) {
      if (ownedSet.has(key)) return true;
      const plus = cardByKey.get(key + "+");
      return !!(plus && plus.UnlockType === "升级" && plus.UnlockValue === key && ownedSet.has(key + "+"));
    }
    // 还要再选几张才能凑齐必备卡：未满足的必备卡，加上它们的基础卡（升级卡要先有基础卡）
    function neededCount(ownedSet, required) {
      const need = new Set();
      const add = (k) => {
        if (need.has(k) || satisfied(ownedSet, k)) return;
        need.add(k);
        const c = cardByKey.get(k);
        if (c && c.UnlockType === "升级") add(c.UnlockValue);
      };
      for (const k of required) add(k);
      return need.size;
    }

    // 逐轮重放一套 steps（0/1/2 = 选第几张，"r" = 重抽），带上每轮的候选，给界面展示
    function replay(pred, steps) {
      let owned = pred.finalCards.map((c) => c.key);
      const rng = pred.rngAfter.clone();
      const budget = pred.scene.funds;
      const rounds = [];
      let spent = 0;
      let draws = [drawThree(rewardPool(owned, pred.level), rng)];
      let rerolls = 0;
      let roundCost = 0;
      for (const t of steps) {
        if (rounds.length >= ROUNDS) break;
        if (t === "r") {
          const cost = Math.trunc((rerolls + 1) * 0.03 * (budget + 1000));
          if (spent + cost > budget) break;
          spent += cost;
          roundCost += cost;
          rerolls++;
          draws.push(drawThree(rewardPool(owned, pred.level), rng));
        } else {
          const cands = draws[draws.length - 1];
          const e = cands[t];
          if (!e) break;
          rounds.push({
            round: rounds.length + 1,
            rerolls,
            cost: roundCost,
            draws: draws.map((d) => d.map((x) => view(x.key))),
            picked: view(e.key),
            index: t,
          });
          owned = applyPick(owned, e.key);
          rerolls = 0;
          roundCost = 0;
          draws = rounds.length < ROUNDS ? [drawThree(rewardPool(owned, pred.level), rng)] : [];
        }
      }
      return { rounds, owned, spent, budget, finished: rounds.length >= ROUNDS };
    }

    /*
     * pred：predict() 的结果。required：必备卡的 key 数组。
     * opts：{ players（1~4）, exclude 排除的卡 key 数组（搜索时不选）, width 总束宽, maxRerollsPerRound, target, onProgress(done, total), shouldCancel() }
     * 返回 { plans（最多 3 套，按杯数从少到多）, best 不满足必备卡时最接近的一套, stats }
     */
    async function search(pred, required, opts) {
      opts = opts || {};
      const width = opts.width || 120;
      const maxK = opts.maxRerollsPerRound == null ? 8 : opts.maxRerollsPerRound;
      const players = opts.players || 1;
      const target = opts.target != null ? opts.target : pred.reward.clear.rows[players - 1].need;
      const budget = pred.scene.funds;
      const level = pred.level;
      const base = pred.finalCards.map((c) => c.key);
      const exclude = new Set(opts.exclude || []);
      const req = Array.from(new Set(required));
      // 勾选了跳跃连击：不管今天有没有「跳单出杯」词条，所有出杯都按跳单出杯算（玩家自己去跳单）
      const forceJump = req.some((k) => k === "跳跃连击" || k === "跳跃连击+");
      // 排除的卡不能选；必备卡（含升级卡要先有的基础卡）里有被排除的就不可能满足
      const chain = (k) => {
        const c = cardByKey.get(k);
        return c && c.UnlockType === "升级" ? [k].concat(chain(c.UnlockValue)) : [k];
      };
      for (const k of req) {
        const hit = chain(k).find((x) => exclude.has(x));
        if (hit) return { plans: [], best: null, stats: { evals: 0, reason: "必备卡「" + (cardByKey.get(k) || {}).name + "」需要「" + (cardByKey.get(hit) || {}).name + "」，但它被排除了" } };
      }
      // 极限出杯日：快出和极限出杯互斥，没有「平行时间」的卡组收益模型直接判为做不到（income.js）。
      // 开局没有它，所以必须在 20 轮里拿到，自动加进必备卡（用户已勾选的不重复加）
      const PARALLEL = "平行时间";
      const autoReq = [];
      if (pred.devils.some((d) => d.key === "难度-极限出杯") && !satisfied(new Set(base), PARALLEL) && !req.some((k) => k === PARALLEL)) {
        if (!cardByKey.get(PARALLEL)) return { plans: [], best: null, stats: { evals: 0, reason: "今天要求极限出杯，但找不到「平行时间」这张卡" } };
        if (exclude.has(PARALLEL)) return { plans: [], best: null, stats: { evals: 0, reason: "今天要求极限出杯，必须拿到「平行时间」，但它被排除了" } };
        req.push(PARALLEL);
        autoReq.push(PARALLEL);
      }
      const PENALTY = 2 * MAX_CUPS; // 还没拿到平行时间的卡组排在所有「已经能做到」的卡组后面
      const rerollCost = (k) => Math.trunc(k * 0.03 * (budget + 1000));

      // 卡组评分：到满额的杯数；3000 杯内达不到就按 3000 杯时离目标多远往后排（都越小越好）
      const scoreCache = new Map();
      const deckKeyOf = (owned) => owned.slice().sort().join(",");
      let evals = 0;
      function evaluate(owned, dk) {
        if (scoreCache.has(dk)) return scoreCache.get(dk);
        evals++;
        const scoreOf = (r) => (r.reached ? r.cups - (r.total - target) / r.avg // 杯数是整数，减去超出目标的部分，让同杯数的方案能分出高下
          : MAX_CUPS + (1 - r.total / target) * MAX_CUPS);
        let r = I.simulateIncome(pred, owned, { target, players, maxCups: MAX_CUPS, forceJump });
        let score, possible = true;
        if (r.impossible) {
          // 做不到不能直接剪掉，否则「先选平行时间」这条路的所有中间卡组都被丢掉。
          // 按「如果已经有平行时间」估一个潜力分，排在真正做得到的卡组后面
          possible = false;
          r = I.simulateIncome(pred, owned.concat([PARALLEL]), { target, players, maxCups: MAX_CUPS, forceJump });
          score = r.impossible ? Infinity : PENALTY + scoreOf(r);
        } else score = scoreOf(r);
        const out = { score, reached: possible && !!r.reached, cups: possible ? r.cups : null, total: r.total };
        scoreCache.set(dk, out);
        return out;
      }

      const rootRng = pred.rngAfter.clone();
      const rootCands = drawThree(rewardPool(base, level), rootRng);
      if (!rootCands.length) return { plans: [], best: null, stats: { evals: 0, reason: "候选池不足 3 张，无法抽卡" } };
      let beam = [{
        owned: base, round: 0, steps: "", spent: 0, rng: rootRng, cands: rootCands,
        need: neededCount(new Set(base), req), score: 0,
      }];
      if (beam[0].need > ROUNDS) return { plans: [], best: null, stats: { evals: 0, reason: "必备卡需要的轮数超过 20 轮" } };

      let lastYield = Date.now();
      const tick = async () => {
        if (Date.now() - lastYield > 40) {
          await new Promise((r) => setTimeout(r, 0));
          lastYield = Date.now();
        }
      };

      let finals = [];
      for (let round = 0; round < ROUNDS; round++) {
        if (opts.shouldCancel && opts.shouldCancel()) return { cancelled: true, plans: [], best: null, stats: { evals } };
        if (opts.onProgress) opts.onProgress(round, ROUNDS);
        const children = new Map(); // key -> node，同卡组同随机数位置只留花钱少的
        for (const node of beam) {
          await tick();
          const pool = rewardPool(node.owned, level);
          let cands = node.cands;
          let rng = node.rng; // cands 抽完之后的随机数状态
          let spent = node.spent;
          for (let k = 0; ; k++) {
            for (let i = 0; i < cands.length; i++) {
              const key = cands[i].key;
              if (exclude.has(key)) continue;
              const owned = applyPick(node.owned, key);
              const nr = round + 1;
              const set = new Set(owned);
              const need = neededCount(set, req);
              if (need > ROUNDS - nr) continue;
              let nextCands = [];
              let nrng = rng;
              if (nr < ROUNDS) {
                nrng = rng.clone();
                nextCands = drawThree(rewardPool(owned, level), nrng);
                if (!nextCands.length) continue; // 池子空了，这条路走不下去
              }
              const dk = deckKeyOf(owned);
              const ck = nr < ROUNDS ? dk + "|" + nrng.state.toString() : dk;
              const prev = children.get(ck);
              if (prev && prev.spent <= spent) continue;
              const ev = evaluate(owned, dk);
              if (ev.score === Infinity) continue;
              children.set(ck, {
                owned, round: nr, steps: node.steps + "r".repeat(k) + i, spent, rng: nrng, cands: nextCands,
                need, score: ev.score, dk, ev,
              });
            }
            const nk = k + 1;
            if (nk > maxK || !cands.length) break;
            const cost = rerollCost(nk);
            if (spent + cost > budget) break;
            spent += cost;
            rng = rng.clone();
            cands = drawThree(pool, rng);
          }
        }
        const all = Array.from(children.values());
        if (round === ROUNDS - 1) { finals = all; break; }
        if (!all.length) { finals = []; break; }
        // 分层：还差几张必备卡 × 资金用了多少，每层各留前若干个
        const groups = new Map();
        for (const n of all) {
          const g = n.need * BUCKETS + Math.min(BUCKETS - 1, Math.floor((n.spent / budget) * BUCKETS));
          if (!groups.has(g)) groups.set(g, []);
          groups.get(g).push(n);
        }
        const quota = Math.max(8, Math.ceil(width / groups.size));
        beam = [];
        for (const list of groups.values()) {
          list.sort((a, b) => a.score - b.score || a.spent - b.spent);
          for (let i = 0; i < Math.min(quota, list.length); i++) beam.push(list[i]);
        }
      }
      if (opts.onProgress) opts.onProgress(ROUNDS, ROUNDS);

      const stats = { evals, decks: scoreCache.size };
      const done = finals.filter((n) => n.need === 0 && n.score < PENALTY);
      // 同一套卡组只留花钱最少的，取前 3
      done.sort((a, b) => a.score - b.score || a.spent - b.spent);
      // 3 套方案之间至少差 2 张卡，否则只是同一套卡的小改动
      const diff = (a, b) => {
        const sb = new Set(b);
        return a.filter((k) => !sb.has(k)).length;
      };
      const picked = [];
      for (const n of done) {
        if (picked.every((q) => diff(n.owned, q.owned) >= 2)) picked.push(n);
        if (picked.length >= 3) break;
      }
      for (const n of done) { // 差异够大的不足 3 套时，用剩下的补齐
        if (picked.length >= 3) break;
        if (!picked.some((q) => q.dk === n.dk)) picked.push(n);
      }
      const toPlan = (n) => {
        const rp = replay(pred, n.steps.split("").map((c) => (c === "r" ? "r" : +c)));
        const r = I.simulateIncome(pred, rp.owned, { target, players, maxCups: MAX_CUPS, forceJump });
        return {
          steps: n.steps,
          deck: rp.owned.map(view),
          rounds: rp.rounds,
          spent: rp.spent,
          budget: rp.budget,
          rerolls: rp.rounds.reduce((a, x) => a + x.rerolls, 0),
          income: r,
          required: req.map((k) => ({ key: k, ok: satisfied(new Set(rp.owned), k), auto: autoReq.includes(k) })),
        };
      };
      const plans = picked.map(toPlan);
      let best = null;
      if (!plans.length && finals.length) {
        finals.sort((a, b) => a.need - b.need || a.score - b.score);
        best = toPlan(finals[0]);
        stats.reason = "在重抽资金和 20 轮内凑不齐全部必备卡；下面是最接近的一套";
      } else if (!plans.length) {
        stats.reason = "没有找到可行方案";
      }
      return { plans, best, stats };
    }

    return { eligibleCards, search, replay, neededCount };
  }

  const api = { createOptimizer };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SubwayOptimizer = api;
})(typeof window !== "undefined" ? window : globalThis);
