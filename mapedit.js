/*
 * 地铁关卡地图：加载 assets/maps/<关卡>_<外观>.js（build_map.py 生成，里面是 SVG 文本），
 * 并允许拖动「普通工作台」上的器具来调整布局。
 *
 * 规则：
 *   - 可拖动的是 .unit[data-drag]：普通工作台上的机器（点单台、水缸不能动）和固定台上的取杯器 / 取号机
 *   - 只能放到普通工作台的格子上；固定台（点单台 / 出餐台）和放着水缸的台子不能放
 *   - 增高架（收纳大师，每升一级多一个）：初始在送货区，可拖到员工区地面或空的普通工作台上，每格一个
 *   - 放到已有器具的格子上 = 两个器具互换位置；取杯器只能去空格，或回到原来的固定台（那里被占了就和占位的器具互换）
 *   - 取杯器离开后，它原来的固定台变成普通工作台，可以放别的器具
 *   - 布局记在 localStorage（每个关卡 + 外观一份），可一键还原
 * 器具槽位（桌面冰柜 / 红酒柜 / 增高架 / 冰淇淋机 / 啤酒架 = 2×2，啤酒机 = 1×3）：
 *   - 把菜单里的原料拖到器具上（落在某一格 = 放那一格，落在器具其它位置 = 放第一个空格），点一下已放的格子清空
 *   - 原料记在器具上，器具被拖走或互换时原料跟着走；存在 localStorage（ftc-mapstock:）
 *   - 放置规则按游戏代码：见 ACCEPT / reasonOf
 * 不检查走位、动线或游戏里的实际摆放限制，只是个规划用的草图。
 */
(function (root) {
  "use strict";

  const KEY = "ftc-maplayout:";
  const STOCK_KEY = "ftc-mapstock:";
  // 每类器具能收的原料类别（build_data.py 的 place_of）：r 瓶 / 罐 / 粉等，ic 冰淇淋口味，bm 金属啤酒桶，bs 木桶啤酒
  // t = 空桌面（每格 1 个，瓶 / 罐 / 粉和啤酒桶都行；冰淇淋口味要进机器）
  const ACCEPT = { r: ["r"], rw: ["r"], ic: ["ic"], bm: ["bm"], bs: ["bm", "bs"], t: ["r", "bm", "bs", "f"] };
  // 按原料名限定的器具：tb 茶桶架（茶叶 / 茶包，即茶水）、pm 软饮调和机（汽水：可乐）
  const POP_MIX = new Set(["柠汽", "蓝汽", "薄汽", "荔汽", "柠可", "炸弹", "薄可", "醒脑", "蓝可", "变异", "荔可", "爱恋", "青柠蓝柑", "薄荷青柠", "荔枝蓝柑", "薄荷荔枝"]);
  const KEYED = {
    tb: { ok: (k) => /^tealeaf_/.test(k) || /茶包$/.test(k), msg: "茶桶架只能放茶水（茶叶 / 茶包）" },
    pm: { ok: (k) => k === "可乐" || POP_MIX.has(k), msg: "软饮调和机只能放汽水" },
  };
  const CSS = ".dslot{cursor:pointer}.dslot .dc{fill:rgba(15,20,32,.72);stroke:#c3cce0;stroke-width:1.5;stroke-dasharray:4 3}" +
    ".dslot.on .dc{stroke-dasharray:none;fill:rgba(255,255,255,.9);stroke:#4a5163}.dbg{fill:rgba(20,26,40,.55);stroke:#2c3550;stroke-width:1.5}" +
    ".dslot img{width:100%;height:100%;display:block;object-fit:contain;pointer-events:none}.dslot img.crop-top,.dslot img.crop-bot{object-fit:cover;height:auto;width:100%}.dslot .ic{width:100%;height:100%;display:flex;align-items:center;justify-content:center}.dslot img.sy-chocolate{aspect-ratio:36/28}.dslot img.sy-caramel{aspect-ratio:32/29}.dslot img.sy-caramel.crop-bot{aspect-ratio:32/27}" +
    ".dslot img.crop-top{object-position:top}.dslot img.crop-bot{object-position:bottom}" +
    ".dslot.hl .dc{stroke:#ffd54a;stroke-width:3.5;stroke-dasharray:none;fill:rgba(255,213,74,.35)}.dev.hl .dbg{stroke:#ffd54a;stroke-width:3}" +
    ".dev.tgt .dbg{stroke:#4fd1c5;stroke-width:3}.dev.tgt.no .dbg{stroke:#f87171}.dslot.tgt .dc{stroke:#4fd1c5;stroke-width:3.5;stroke-dasharray:none}.dslot.tgt.no .dc{stroke:#f87171}" +
    // 所有带槽位的器具：没放东西的格子几乎透明，能看见器具本身；放了原料的格子照常
    ".dev:not(.has) .dbg{fill:rgba(20,26,40,.08);stroke:rgba(44,53,80,.35)}.dev .dslot:not(.on) .dc{fill:rgba(15,20,32,.1);stroke-opacity:.55}" +
    ".dev.tgt .dbg{fill:rgba(20,26,40,.5)}.dev .dslot.tgt .dc{fill:rgba(79,209,197,.25)}" +
    ".dev.off{display:none}.dev .dhit{fill:transparent}" +
    // 空桌面：平时完全不显示（也不挡着器具），拖原料时才出现；放了原料的才响应点击
    ".dev[data-dk=t] .dbg{display:none}.dev[data-dk=t] .dhit{pointer-events:none}.dev[data-dk=t] .dslot{pointer-events:none}.dev[data-dk=t] .dslot.on{pointer-events:all}" +
    ".dev[data-dk=t] .dslot:not(.on) .dc{opacity:0}.mdrag .dev[data-dk=t] .dhit{pointer-events:all}.mdrag .dev[data-dk=t] .dslot{pointer-events:all}.mdrag .dev[data-dk=t] .dslot:not(.on) .dc{opacity:.85}" +
    ".dev[data-dk=t] .dslot.tgt .dc{opacity:1}" +
    // 地面 / 出餐台的落点只收手挤水果：拖别的原料时不显示、不接
    ".mdrag:not(.mdf) .dev[data-acc][data-dk=t] .dslot:not(.on) .dc{opacity:0}.mdrag:not(.mdf) .dev[data-acc][data-dk=t] .dhit,.mdrag:not(.mdf) .dev[data-acc][data-dk=t] .dslot:not(.on){pointer-events:none}";

  const MAP_VER = "20261230";
  function load(name) {
    return new Promise((resolve, reject) => {
      const maps = (root.SUBWAY_MAPS = root.SUBWAY_MAPS || {});
      if (maps[name]) return resolve(maps[name]);
      const s = document.createElement("script");
      s.src = "assets/maps/" + encodeURIComponent(name) + ".js?v=" + MAP_VER; // 重新生成地图后改这个版本号，避开浏览器缓存
      s.onload = () => (maps[name] ? resolve(maps[name]) : reject(new Error("地图数据缺失")));
      s.onerror = () => reject(new Error("加载失败"));
      document.head.appendChild(s);
    });
  }

  /*
   * mount(box, name, onChange)：把地图放进 box。onChange(已移动的器具数) 在布局变化时调用。
   * 返回 { reset() }；加载失败时返回的 promise 会 reject。
   */
  async function mount(box, name, onChange, opts) {
    const sk = (opts && opts.saveKey) || name; // 存档键：页面传日期，布局按日期存
    const text = await load(name);
    box.innerHTML = text;
    const svg = box.querySelector("svg");
    const st = document.createElementNS("http://www.w3.org/2000/svg", "style");
    st.textContent = CSS;
    svg.insertBefore(st, svg.firstChild);
    svg.removeAttribute("width");
    svg.removeAttribute("height");
    svg.style.width = "100%";
    svg.style.height = (opts && opts.fit) ? "100%" : "auto";
    if (opts && opts.fit) svg.setAttribute("preserveAspectRatio", "xMinYMin meet");
    svg.style.display = "block";
    if (getComputedStyle(box).position === "static") box.style.position = "relative";
    let items = (opts && opts.items) || {}; // key -> { name, url, cls, pl, why }
    const hoverCb = (opts && opts.onHover) || null;

    const units = Array.from(svg.querySelectorAll(".unit[data-drag]"));
    const slots = new Map();
    svg.querySelectorAll(".slot").forEach((r) => slots.set(r.dataset.x + "," + r.dataset.y, r));
    const at = new Map(); // "cx,cy" -> unit
    const cellOf = (u) => +u.dataset.cx + "," + +u.dataset.cy;
    units.forEach((u) => at.set(cellOf(u), u));

    // ---- 增高架（收纳大师）：放在送货区，可拖到员工区地面或空的普通工作台上 ----
    const NS = "http://www.w3.org/2000/svg";
    const RACK_KEY = "ftc-maprack:";
    const info = svg.querySelector("#rackinfo");
    const cellsOf = (s) => (s ? s.split(";") : []);
    const groundKeys = info ? cellsOf(info.dataset.ground) : [];
    const startKeys = info ? cellsOf(info.dataset.start) : [];
    const sg = svg.querySelector(".slots");
    groundKeys.forEach((k) => {
      const [x, y] = k.split(",");
      const r = document.createElementNS(NS, "rect");
      r.setAttribute("class", "slot");
      r.setAttribute("x", x * 100); r.setAttribute("y", y * 100); r.setAttribute("width", 100); r.setAttribute("height", 100); r.setAttribute("rx", 8);
      r.dataset.x = x; r.dataset.y = y; r.dataset.ok = "g";
      slots.set(k, r);
      sg.appendChild(r);
    });
    // ---- 器具槽位：原料记在器具上（uid 取器具最初所在的格子，拖到别处 uid 不变）----
    const devs = new Map(); // uid -> { g, kind, n, name, cells: [{g, sc}] }
    let stock = {};
    try { stock = JSON.parse(localStorage.getItem(STOCK_KEY + sk) || "{}") || {}; } catch (e) { stock = {}; }
    const NS_ = "http://www.w3.org/2000/svg";
    const placedCount = () => placed().size;
    function placed() {
      const out = new Set();
      devs.forEach((d, uid) => { if (!d.g.classList.contains("off")) (stock[uid] || []).forEach((k) => { if (k) out.add(k); }); });
      return out;
    }
    function saveStock() {
      const o = {};
      Object.keys(stock).forEach((u) => { if ((stock[u] || []).some(Boolean)) o[u] = stock[u]; });
      try { if (Object.keys(o).length) localStorage.setItem(STOCK_KEY + sk, JSON.stringify(o)); else localStorage.removeItem(STOCK_KEY + sk); } catch (e) { /* 忽略 */ }
    }
    // 槽位排布（相对器具中心）：啤酒机 1×3，其余 2×2
    function geom(kind, n) {
      const c = kind === "r" ? 34 : 44, gap = kind === "r" ? 4 : 6, pad = 5;
      const cells = [];
      // 红酒柜（Shelf_OnTable.gd Obj_A/B/X/Y）：上下两层，每层左右两格，层间隔 114
      if (kind === "rw") { const w = 36, dx = 22, dy = 57; for (let i = 0; i < 4; i++) cells.push([(i % 2 ? dx : -dx) - w / 2, (i >> 1 ? dy : -dy) - w / 2, w, w]); return { cells, bg: [-dx - w / 2 - pad, -dy - w / 2 - pad, 2 * dx + w + 2 * pad, 2 * dy + w + 2 * pad] }; }
      if (n === 1) return { cells: [[-20, -20, 40, 40]], bg: [-23, -23, 46, 46] };
      if (n === 2) { const w = 2 * c + gap; return { cells: [[-c - gap / 2, -c / 2, c, c], [gap / 2, -c / 2, c, c]], bg: [-w / 2 - pad, -c / 2 - pad, w + 2 * pad, c + 2 * pad] }; }
      if (n === 3) { for (let i = 0; i < 3; i++) cells.push([-(1.5 * c + gap) + i * (c + gap), -c / 2, c, c]); return { cells, bg: [-(1.5 * c + gap) - pad, -c / 2 - pad, 3 * c + 2 * gap + 2 * pad, c + 2 * pad] }; }
      for (let i = 0; i < n; i++) cells.push([(i % 2 ? gap / 2 : -c - gap / 2), (i >> 1 ? gap / 2 : -c - gap / 2), c, c]);
      return { cells, bg: [-c - gap / 2 - pad, -c - gap / 2 - pad, 2 * c + gap + 2 * pad, 2 * c + gap + 2 * pad] };
    }
    function buildDev(g) {
      const kind = g.dataset.dk, n = +g.dataset.n, uid = g.dataset.du, cx = +g.dataset.cx, cy = +g.dataset.cy;
      const gm = geom(kind, n);
      const hit = (g.dataset.hit || "").split(" ").map(Number);
      let h = '<rect class="dhit" x="' + hit[0] + '" y="' + hit[1] + '" width="' + hit[2] + '" height="' + hit[3] + '"/>' +
        '<rect class="dbg" x="' + (cx + gm.bg[0]) + '" y="' + (cy + gm.bg[1]) + '" width="' + gm.bg[2] + '" height="' + gm.bg[3] + '" rx="8"/>';
      gm.cells.forEach((c, i) => { h += '<g class="dslot" data-i="' + i + '"><rect class="dc" x="' + (cx + c[0]) + '" y="' + (cy + c[1]) + '" width="' + c[2] + '" height="' + c[3] + '" rx="5"/><g class="sc"></g></g>'; });
      g.innerHTML = h;
      const cells = Array.from(g.querySelectorAll(".dslot")).map((el, i) => ({ g: el, sc: el.querySelector(".sc"), box: [cx + gm.cells[i][0], cy + gm.cells[i][1], gm.cells[i][2], gm.cells[i][3]] }));
      const d = { g, kind, n, uid, name: g.dataset.dn || "", acc: g.dataset.acc || "", cells };
      devs.set(uid, d);
      renderDev(d);
      return d;
    }
    const esc_ = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    function renderDev(d) {
      const arr = stock[d.uid] || [];
      d.cells.forEach((c, i) => {
        const k = arr[i], it = k && items[k];
        c.g.classList.toggle("on", !!k);
        d.g.classList.toggle("has", arr.some(Boolean));
        c.g.dataset.key = k || "";
        const b = c.box;
        c.sc.innerHTML = k ? (it && it.url
          ? '<foreignObject x="' + (b[0] + 2) + '" y="' + (b[1] + 2) + '" width="' + (b[2] - 4) + '" height="' + (b[3] - 4) + '"><div xmlns="http://www.w3.org/1999/xhtml" class="ic"><img src="' + esc_(it.url) + '" class="' + esc_(it.cls || "") + '" alt="" draggable="false" referrerpolicy="no-referrer"></div></foreignObject>'
          : it && it.color
          ? '<circle cx="' + (b[0] + b[2] / 2) + '" cy="' + (b[1] + b[3] / 2) + '" r="' + (Math.min(b[2], b[3]) / 2 - 5) + '" fill="' + esc_(it.color) + '" stroke="rgba(255,255,255,.7)" stroke-width="1.5"/>'
          : '<text x="' + (b[0] + b[2] / 2) + '" y="' + (b[1] + b[3] / 2 + 5) + '" text-anchor="middle" font-size="13" font-weight="700" fill="#1b2030">' + esc_(((it && it.name) || k).slice(0, 2)) + "</text>") +
          "<title>" + esc_((it && it.name) || k) + "（" + esc_(d.name) + "）</title>" : "";
      });
    }
    const renderAll = () => devs.forEach(renderDev);
    // 空桌面只在没被器具 / 增高架占着时才有
    function syncTops() {
      devs.forEach((d) => {
        if (d.kind !== "t") return;
        const key = d.g.dataset.cell;
        d.g.classList.toggle("off", at.has(key) || rackAt.has(key));
      });
    }
    svg.querySelectorAll(".dev").forEach(buildDev);

    // 能不能放：返回不能放的原因（空串 = 可以）
    function reasonOf(d, key) {
      const it = items[key];
      if (!it) return "没有这个原料的信息";
      if (!it.pl) return "「" + it.name + "」" + (it.why || "不能放进器具");
      if (KEYED[d.kind]) return KEYED[d.kind].ok(key) ? "" : KEYED[d.kind].msg;
      if (it.pl === "f" && !ACCEPT[d.kind].includes("f")) return "手挤水果要放在地面、工作台或点单台上，不能放进" + d.name;
      if (d.acc ? d.acc !== it.pl : !ACCEPT[d.kind].includes(it.pl)) {
        if (d.acc) return d.name + "只能放手挤水果（橙子、柠檬）";
        if (d.kind === "r" || d.kind === "rw" || d.kind === "t") return it.pl === "ic" ? "冰淇淋口味要放进冰淇淋机" : it.pl === "pm" ? "汽水要放进软饮调和机" : "啤酒要放进啤酒机或啤酒架";
        if (d.kind === "ic") return d.name + "只能放冰淇淋口味";
        if (d.kind === "bm" && it.pl === "pm") return "汽水要放进软饮调和机";
        if (d.kind === "bm") return it.pl === "bs" ? "啤酒机只收小麦、IPA、世涛，「" + it.name + "」请放啤酒架" : d.name + "只能放啤酒桶";
        return d.name + "只能放啤酒桶";
      }
      return "";
    }
    let toastT = 0;
    function toast(msg) {
      let t = box.querySelector(".maptoast");
      if (!t) {
        t = document.createElement("div");
        t.className = "maptoast";
        t.style.cssText = "position:absolute;left:50%;top:12px;transform:translateX(-50%);background:rgba(190,40,40,.95);color:#fff;padding:6px 14px;border-radius:8px;font-size:14px;pointer-events:none;z-index:5;transition:opacity .2s;box-shadow:0 4px 14px rgba(0,0,0,.4)";
        box.appendChild(t);
      }
      t.textContent = msg;
      t.style.opacity = "1";
      clearTimeout(toastT);
      toastT = setTimeout(() => { t.style.opacity = "0"; }, 2000);
    }
    // 放进 d 的第 idx 格（idx 缺省 = 第一个空格）；失败时提示原因
    function putIn(d, key, idx) {
      const bad = reasonOf(d, key);
      if (bad) { toast(bad); return false; }
      const arr = (stock[d.uid] = (stock[d.uid] || []).slice(0, d.n));
      while (arr.length < d.n) arr.push(null);
      let i = idx;
      if (i == null) {
        i = arr.findIndex((k) => !k);
        if (i < 0) { toast(d.name + "已满（" + d.n + " 格），点一下已放的格子可清空"); return false; }
      }
      arr[i] = key;
      renderDev(d);
      save();
      return true;
    }
    function clearSlot(d, i) {
      const arr = stock[d.uid];
      if (!arr || !arr[i]) return;
      arr[i] = null;
      renderDev(d);
      save();
    }
    // 屏幕坐标下的器具 / 槽位
    function slotAt(x, y) {
      const els = document.elementsFromPoint(x, y);
      const pick = (sel) => { // 器具自己的格子优先于它下面的空桌面
        for (const el of els) {
          const s = el.closest && el.closest(".dslot");
          if (!s || !svg.contains(s)) continue;
          const dg = s.closest(".dev");
          if (dg.dataset.dk === "t" ? sel === "t" : sel === "d") return { d: devs.get(dg.dataset.du), i: +s.dataset.i };
        }
        for (const el of els) {
          const dg = el.closest && el.closest(".dev");
          if (dg && svg.contains(dg) && (dg.dataset.dk === "t" ? sel === "t" : sel === "d")) return { d: devs.get(dg.dataset.du), i: null };
        }
        return null;
      };
      return pick("d") || pick("t");
    }
    const clearTgt = () => svg.querySelectorAll(".tgt").forEach((e) => e.classList.remove("tgt", "no"));
    // 从菜单拖原料进来（HTML5 拖放；原料 key 由页面放在 SubwayMapEdit.dragging）
    svg.addEventListener("dragover", (e) => {
      const key = root.SubwayMapEdit && root.SubwayMapEdit.dragging;
      if (!key) return;
      e.preventDefault();
      clearTgt();
      const t = slotAt(e.clientX, e.clientY);
      if (!t) return;
      const bad = !!reasonOf(t.d, key);
      t.d.g.classList.add("tgt");
      if (bad) t.d.g.classList.add("no");
      if (t.i != null) { t.d.cells[t.i].g.classList.add("tgt"); if (bad) t.d.cells[t.i].g.classList.add("no"); }
      e.dataTransfer.dropEffect = bad ? "none" : "copy";
    });
    svg.addEventListener("dragleave", (e) => { if (!svg.contains(e.relatedTarget)) clearTgt(); });
    svg.addEventListener("drop", (e) => {
      const key = root.SubwayMapEdit && root.SubwayMapEdit.dragging;
      clearTgt();
      if (!key) return;
      e.preventDefault();
      const t = slotAt(e.clientX, e.clientY);
      if (t) putIn(t.d, key, t.i);
    });
    // 点已放的格子 = 清空。不用 click：按下时器具会进入拖动（DOM 被挪动、指针被捕获），click 常常丢；
    // 改成按下时记下点在哪个格子上，松手时位移很小就当作点击
    let dragMoved = false;
    let tap = null;
    // 悬停格子 → 通知页面高亮用到这个原料的饮品
    let hoverKey = null;
    svg.addEventListener("mousemove", (e) => {
      if (!hoverCb) return;
      const t = slotAt(e.clientX, e.clientY);
      const k = t && t.i != null ? t.d.cells[t.i].g.dataset.key || null : null;
      if (k !== hoverKey) { hoverKey = k; hoverCb(k); }
    });
    svg.addEventListener("mouseleave", () => { if (hoverCb && hoverKey) { hoverKey = null; hoverCb(null); } });
    function highlight(keys) {
      devs.forEach((d) => {
        let any = false;
        d.cells.forEach((c) => { const on = !!(keys && c.g.dataset.key && keys.has(c.g.dataset.key)); c.g.classList.toggle("hl", on); any = any || on; });
        d.g.classList.toggle("hl", any);
      });
    }

    const racks = [];
    const rackAt = new Map();
    const itemsBox = svg.querySelector(".items");
    const rackMoved = (u) => u.dataset.cx !== u.dataset.ox || u.dataset.cy !== u.dataset.oy;
    const moved = () => units.filter((u) => u.dataset.cx !== u.dataset.ox || u.dataset.cy !== u.dataset.oy).length + racks.filter(rackMoved).length;
    const save = () => {
      const m = units.filter((u) => u.dataset.cx !== u.dataset.ox || u.dataset.cy !== u.dataset.oy)
        .map((u) => [+u.dataset.ox, +u.dataset.oy, +u.dataset.cx, +u.dataset.cy]);
      try { if (m.length) localStorage.setItem(KEY + sk, JSON.stringify(m)); else localStorage.removeItem(KEY + sk); } catch (e) { /* 存不了就算了 */ }
      try {
        if (racks.some(rackMoved)) localStorage.setItem(RACK_KEY + sk, JSON.stringify(racks.map((u) => [+u.dataset.cx, +u.dataset.cy])));
        else localStorage.removeItem(RACK_KEY + sk);
      } catch (e) { /* 忽略 */ }
      saveStock();
      syncTops();
      if (onChange) onChange(moved(), placedCount());
    };

    // 能不能把 u 放到 (cx, cy)：
    //   - 普通工作台（ok=1）：空格或与普通器具互换
    //   - 取杯器（home）只能去空的普通工作台，或回到自己原来的固定台；不与别的器具互换（它们不能放到固定台上）
    // 取杯器原来所在的固定台：取杯器离开后，它就是一张普通工作台，可以放别的器具
    const homeKeys = new Set(units.filter((u) => u.dataset.home === "1").map((u) => u.dataset.ox + "," + u.dataset.oy));
    const isBench = (key) => { const r = slots.get(key); return !!r && (r.dataset.ok === "1" || homeKeys.has(key)); };
    const canDrop = (u, cx, cy) => {
      const key = cx + "," + cy;
      const r = slots.get(key);
      if (!r) return false;
      if (u.dataset.rack) { // 增高架：地面格或空的普通工作台，每格一个
        const o = rackAt.get(key);
        if (o && o !== u) return false;
        return r.dataset.ok === "g" || (isBench(key) && !at.has(key));
      }
      if (rackAt.has(key)) return false; // 台上放着增高架，机器放不上去
      if (!isBench(key)) return false;
      const home = u.dataset.home === "1";
      const other = at.get(key);
      if (other && other !== u) {
        if (other.dataset.home === "1") return false; // 不能把别的器具换到取杯器的位置上
        return !home || key === u.dataset.ox + "," + u.dataset.oy; // 取杯器只能和占了它原位的器具互换，回到原位
      }
      return true;
    };

    // 放到新格子：重设偏移，并按 y 重新插到正确的遮挡位置
    function place(u, cx, cy) {
      u.dataset.cx = cx;
      u.dataset.cy = cy;
      u.setAttribute("transform", "translate(" + (cx - +u.dataset.ox) * 100 + " " + (cy - +u.dataset.oy) * 100 + ")");
      u.dataset.y = cy * 100 + 50.01;
      const rb = u.querySelector && u.querySelector(".rb");
      if (rb) { rb.setAttribute("transform", "translate(0 " + (isBench(cx + "," + cy) ? -25 : 0) + ")"); }
      const parent = u.parentNode;
      const next = Array.from(parent.children).find((c) => c !== u && c.dataset.y != null && +c.dataset.y > +u.dataset.y);
      parent.insertBefore(u, next || null);
    }
    function apply(list) {
      // 先全部还原，再按存档放置
      units.forEach((u) => place(u, +u.dataset.ox, +u.dataset.oy));
      at.clear();
      units.forEach((u) => at.set(cellOf(u), u));
      // 存档记的是最终位置（可能是多个器具轮换的环），不能逐条按「空格 / 互换」处理：先整体算出最终落点，再一次摆好
      const target = new Map(); // unit -> [cx, cy]
      const used = new Set();
      for (const [ox, oy, cx, cy] of list) {
        const u = units.find((x) => +x.dataset.ox === ox && +x.dataset.oy === oy);
        const key = cx + "," + cy;
        if (!u || target.has(u) || used.has(key) || !isBench(key)) continue;
        target.set(u, [cx, cy]);
        used.add(key);
      }
      // 没动的器具占着自己的原位，和别人的落点冲突就放弃那条记录
      for (const u of units) {
        if (target.has(u)) continue;
        const key = cellOf(u);
        if (used.has(key)) {
          const t = [...target].find(([, c]) => c[0] + "," + c[1] === key);
          if (t) { target.delete(t[0]); used.delete(key); }
        }
        used.add(key);
      }
      at.clear();
      target.forEach((c, u) => place(u, c[0], c[1]));
      units.forEach((u) => at.set(cellOf(u), u));
    }
    try {
      const saved = JSON.parse(localStorage.getItem(KEY + sk) || "[]");
      if (saved.length) apply(saved);
    } catch (e) { /* 坏存档忽略 */ }
    if (onChange) onChange(moved(), placedCount());

    function addRack(i, cell) {
      const [sx, sy] = (startKeys[i] || startKeys[0] || groundKeys[0] || "0,0").split(",").map(Number);
      const g = document.createElementNS(NS, "g");
      g.setAttribute("class", "unit rack");
      g.dataset.drag = "1"; g.dataset.rack = "1";
      g.dataset.ox = sx; g.dataset.oy = sy; g.dataset.cx = sx; g.dataset.cy = sy;
      const px = sx * 100 + 50, py = sy * 100 + 50;
      // 工作台节点的原点在格子中心上方 25（机器和名字都画在这条基线上），地面格的在中心；rb 随落点在两者间切换
      g.innerHTML = '<rect x="' + (px - 50) + '" y="' + (py - 50) + '" width="100" height="100" fill="transparent"/><g class="rb">' +
        '<use href="#p-o_rack" transform="translate(' + px + " " + (py - 6) + ')"/>' +
        '<text x="' + px + '" y="' + (py + 42) + '" text-anchor="middle" font-size="17" font-weight="700" fill="#fff" stroke="#1b2030" stroke-width="4" paint-order="stroke" stroke-linejoin="round">增高架</text>' +
        '<g class="dev" data-dk="r" data-n="4" data-du="rack:' + i + '" data-dn="增高架" data-cx="' + px + '" data-cy="' + (py - 16) + '" data-hit="' + (px - 50) + " " + (py - 50) + ' 100 100"></g></g>';
      buildDev(g.querySelector(".dev"));
      itemsBox.appendChild(g);
      racks[i] = g;
      rackAt.set(sx + "," + sy, g);
      if (cell && canDrop(g, cell[0], cell[1])) {
        rackAt.delete(sx + "," + sy);
        place(g, cell[0], cell[1]);
        rackAt.set(cell[0] + "," + cell[1], g);
      } else place(g, sx, sy);
    }
    function setRacks(n) {
      let saved = [];
      try { saved = JSON.parse(localStorage.getItem(RACK_KEY + sk) || "[]"); } catch (e) { /* 忽略 */ }
      while (racks.length > n) {
        const g = racks.pop();
        rackAt.delete(g.dataset.cx + "," + g.dataset.cy);
        devs.delete("rack:" + racks.length);
        g.remove();
      }
      for (let i = racks.length; i < n; i++) addRack(i, saved[i]);
      syncTops();
      if (onChange) onChange(moved(), placedCount());
    }
    setRacks((opts && opts.racks) || 0);
    syncTops();

    // ---- 拖动 ----
    const toSvg = (e) => {
      const p = svg.createSVGPoint();
      p.x = e.clientX;
      p.y = e.clientY;
      return p.matrixTransform(svg.getScreenCTM().inverse());
    };
    let drag = null;

    // ---- 缩放 / 平移：改 viewBox。滚轮以鼠标位置为中心缩放，放大后在空白处按住拖动平移；右上角有 + − 适应 按钮 ----
    const vbA = svg.viewBox.baseVal;
    const vb0 = { x: vbA.x, y: vbA.y, w: vbA.width, h: vbA.height };
    const view = { x: vb0.x, y: vb0.y, w: vb0.w, h: vb0.h };
    const MAXZ = 8;
    function setView(x, y, w) {
      w = Math.min(vb0.w, Math.max(vb0.w / MAXZ, w));
      const h = w * vb0.h / vb0.w;
      view.w = w; view.h = h;
      view.x = Math.min(vb0.x + vb0.w - w, Math.max(vb0.x, x));
      view.y = Math.min(vb0.y + vb0.h - h, Math.max(vb0.y, y));
      svg.setAttribute("viewBox", view.x + " " + view.y + " " + view.w + " " + view.h);
      svg.style.cursor = w < vb0.w - 1 ? "move" : "";
      zl.textContent = Math.round(vb0.w / w * 100) + "%";
    }
    function zoomAt(px, py, f) { // 缩放 f 倍（f>1 放大），保持 (px,py) 这个点不动
      const w = Math.min(vb0.w, Math.max(vb0.w / MAXZ, view.w / f));
      const k = w / view.w;
      setView(px - (px - view.x) * k, py - (py - view.y) * k, w);
    }
    const bar = document.createElement("div");
    bar.className = "mapzoom";
    bar.style.cssText = "position:absolute;right:10px;bottom:10px;display:flex;gap:4px;align-items:center;z-index:4;font-size:12px;color:#cbd2e4";
    const zl = document.createElement("span");
    zl.style.cssText = "min-width:3.2em;text-align:right;margin-right:2px";
    zl.textContent = "100%";
    [["+", "放大（也可以用滚轮）", () => zoomAt(view.x + view.w / 2, view.y + view.h / 2, 1.4)],
      ["−", "缩小", () => zoomAt(view.x + view.w / 2, view.y + view.h / 2, 1 / 1.4)],
      ["适应", "恢复整张地图", () => setView(vb0.x, vb0.y, vb0.w)]].forEach(([t, tip, fn]) => {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = t; b.title = tip;
      b.style.cssText = "min-width:30px;height:28px;padding:0 8px;border-radius:6px;border:1px solid #3a4560;background:rgba(27,32,48,.92);color:#e8ecf6;cursor:pointer";
      b.addEventListener("click", fn);
      bar.appendChild(b);
    });
    bar.insertBefore(zl, bar.firstChild);
    box.appendChild(bar);
    svg.addEventListener("wheel", (e) => {
      e.preventDefault();
      const p = toSvg(e);
      zoomAt(p.x, p.y, e.deltaY < 0 ? 1.2 : 1 / 1.2);
    }, { passive: false });
    svg.style.touchAction = "none";
    svg.style.userSelect = "none"; // 拖动 / 平移时不要选中地图上的文字
    svg.style.webkitUserSelect = "none";
    svg.addEventListener("selectstart", (e) => e.preventDefault());
    let pan = null;
    const clearMarks = () => slots.forEach((r) => r.classList.remove("can", "swap", "no"));
    const targetOf = (u, dx, dy) => {
      // 用器具中心所在的格子判断落点
      const cx = Math.floor(((+u.dataset.cx) * 100 + 50 + dx) / 100);
      const cy = Math.floor(((+u.dataset.cy) * 100 + 50 + dy) / 100);
      return [cx, cy];
    };
    svg.addEventListener("pointerdown", (e) => {
      const hit = e.button === 0 ? slotAt(e.clientX, e.clientY) : null;
      tap = hit && hit.i != null && hit.d.cells[hit.i].g.dataset.key ? { d: hit.d, i: hit.i, x: e.clientX, y: e.clientY } : null;
      const u = e.target.closest && e.target.closest(".unit[data-drag]");
      if (!u && e.button === 0 && view.w < vb0.w - 1) { // 放大后，在空白 / 不可拖的地方按住拖动 = 平移
        e.preventDefault();
        pan = { cx: e.clientX, cy: e.clientY, x: view.x, y: view.y };
        dragMoved = false;
        try { svg.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
        return;
      }
      if (!u || e.button > 0) return;
      e.preventDefault();
      dragMoved = false;
      drag = { u, start: toSvg(e), base: [(+u.dataset.cx - +u.dataset.ox) * 100, (+u.dataset.cy - +u.dataset.oy) * 100], dx: 0, dy: 0 };
      u.classList.add("dragging");
      svg.classList.add("drag");
      u.parentNode.appendChild(u); // 拖动时放到最上层
      slots.forEach((r) => {
        const x = +r.dataset.x, y = +r.dataset.y;
        if (x === +u.dataset.cx && y === +u.dataset.cy) return;
        if (!canDrop(u, x, y)) return;
        r.classList.add("can");
        const o = at.get(x + "," + y);
        if (o && o !== u) r.classList.add("swap");
      });
      try { svg.setPointerCapture(e.pointerId); } catch (err) { /* 合成事件等没有活动指针，忽略 */ }
    });
    svg.addEventListener("pointermove", (e) => {
      if (pan) {
        const k = svg.getScreenCTM().a || 1; // 屏幕像素 / 地图单位
        const dx = e.clientX - pan.cx, dy = e.clientY - pan.cy;
        if (Math.abs(dx) + Math.abs(dy) > 4) dragMoved = true;
        setView(pan.x - dx / k, pan.y - dy / k, view.w);
        return;
      }
      if (!drag) return;
      const p = toSvg(e);
      drag.dx = p.x - drag.start.x;
      drag.dy = p.y - drag.start.y;
      if (Math.abs(drag.dx) + Math.abs(drag.dy) > 6) dragMoved = true;
      const u = drag.u;
      u.setAttribute("transform", "translate(" + (drag.base[0] + drag.dx) + " " + (drag.base[1] + drag.dy) + ")");
      slots.forEach((r) => r.classList.remove("no"));
      const [cx, cy] = targetOf(u, drag.dx, drag.dy);
      const r = slots.get(cx + "," + cy);
      if (r && !canDrop(u, cx, cy) && !(cx === +u.dataset.cx && cy === +u.dataset.cy)) r.classList.add("no"); // 不能放（固定台 / 水缸台 / 取杯器的互换等）
    });
    const end = (e, cancel) => {
      if (!drag) return;
      const { u, dx, dy } = drag;
      drag = null;
      u.classList.remove("dragging");
      svg.classList.remove("drag");
      clearMarks();
      const from = [+u.dataset.cx, +u.dataset.cy];
      const [cx, cy] = cancel ? from : targetOf(u, dx, dy);
      if ((cx === from[0] && cy === from[1]) || !canDrop(u, cx, cy)) { place(u, from[0], from[1]); return; }
      if (u.dataset.rack) {
        rackAt.delete(from[0] + "," + from[1]);
        place(u, cx, cy);
        rackAt.set(cx + "," + cy, u);
        save();
        return;
      }
      const other = at.get(cx + "," + cy);
      at.delete(from[0] + "," + from[1]);
      if (other && other !== u) { at.delete(cx + "," + cy); place(other, from[0], from[1]); at.set(from[0] + "," + from[1], other); }
      place(u, cx, cy);
      at.set(cx + "," + cy, u);
      save();
    };
    svg.addEventListener("pointerup", (e) => {
      pan = null;
      end(e, false);
      const t = tap;
      tap = null;
      if (t && Math.abs(e.clientX - t.x) + Math.abs(e.clientY - t.y) < 6) clearSlot(t.d, t.i);
    });
    svg.addEventListener("pointercancel", (e) => { pan = null; tap = null; end(e, true); });

    return {
      setRacks,
      setItems(o) { items = o || {}; renderAll(); },
      setDragging(on) { svg.classList.toggle("mdrag", !!on); const it = on && items[root.SubwayMapEdit.dragging]; svg.classList.toggle("mdf", !!(it && it.pl === "f")); }, // 正在从菜单拖原料：显示空桌面的落点
      highlight,
      placed,
      clearStock() { stock = {}; try { localStorage.removeItem(STOCK_KEY + sk); } catch (e) { /* 忽略 */ } renderAll(); if (onChange) onChange(moved(), 0); },
      reset() {
        stock = {};
        renderAll();
        apply([]);
        const n = racks.length;
        setRacks(0);
        try { localStorage.removeItem(KEY + sk); localStorage.removeItem(RACK_KEY + sk); localStorage.removeItem(STOCK_KEY + sk); } catch (e) { /* 忽略 */ }
        setRacks(n);
        syncTops();
        if (onChange) onChange(0, 0);
      },
    };
  }

  // 导出 / 导入某张地图的全部本机存档（器具位置、增高架位置、原料摆放），用于方案分享
  const STORES = [["l", KEY], ["r", "ftc-maprack:"], ["s", STOCK_KEY]];
  function dump(name) {
    const o = {};
    try {
      STORES.forEach(([k, pre]) => { const v = localStorage.getItem(pre + name); if (v) o[k] = JSON.parse(v); });
    } catch (e) { /* 忽略 */ }
    return o;
  }
  // 写回存档；调用方随后重新 mount 即可还原（o 为空 = 清掉这张地图的布局）
  function loadState(name, o) {
    o = o || {};
    try {
      STORES.forEach(([k, pre]) => {
        if (o[k] && typeof o[k] === "object") localStorage.setItem(pre + name, JSON.stringify(o[k]));
        else localStorage.removeItem(pre + name);
      });
    } catch (e) { /* 忽略 */ }
  }

  const api = { mount, dump, load: loadState };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SubwayMapEdit = api;
})(typeof window !== "undefined" ? window : globalThis);
