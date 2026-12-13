/*
 * 地铁关卡地图：加载 assets/maps/<关卡>_<外观>.js（build_map.py 生成，里面是 SVG 文本），
 * 并允许拖动「普通工作台」上的器具来调整布局。
 *
 * 规则：
 *   - 可拖动的是 .unit[data-drag]：普通工作台上的机器（点单台、水缸不能动）和固定台上的取杯器
 *   - 只能放到普通工作台的格子上；固定台（点单台 / 出餐台）和放着水缸的台子不能放
 *   - 增高架（收纳大师，每升一级多一个）：初始在送货区，可拖到员工区地面或空的普通工作台上，每格一个
 *   - 放到已有器具的格子上 = 两个器具互换位置；取杯器只能去空格（或回到原来的固定台），不互换
 *   - 布局记在 localStorage（每个关卡 + 外观一份），可一键还原
 * 不检查走位、动线或游戏里的实际摆放限制，只是个规划用的草图。
 */
(function (root) {
  "use strict";

  const KEY = "ftc-maplayout:";

  function load(name) {
    return new Promise((resolve, reject) => {
      const maps = (root.SUBWAY_MAPS = root.SUBWAY_MAPS || {});
      if (maps[name]) return resolve(maps[name]);
      const s = document.createElement("script");
      s.src = "assets/maps/" + encodeURIComponent(name) + ".js";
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
    const text = await load(name);
    box.innerHTML = text;
    const svg = box.querySelector("svg");
    svg.removeAttribute("width");
    svg.removeAttribute("height");
    svg.style.width = "100%";
    svg.style.height = "auto";
    svg.style.display = "block";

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
    const racks = [];
    const rackAt = new Map();
    const itemsBox = svg.querySelector(".items");
    const rackMoved = (u) => u.dataset.cx !== u.dataset.ox || u.dataset.cy !== u.dataset.oy;
    const moved = () => units.filter((u) => u.dataset.cx !== u.dataset.ox || u.dataset.cy !== u.dataset.oy).length + racks.filter(rackMoved).length;
    const save = () => {
      const m = units.filter((u) => u.dataset.cx !== u.dataset.ox || u.dataset.cy !== u.dataset.oy)
        .map((u) => [+u.dataset.ox, +u.dataset.oy, +u.dataset.cx, +u.dataset.cy]);
      try { if (m.length) localStorage.setItem(KEY + name, JSON.stringify(m)); else localStorage.removeItem(KEY + name); } catch (e) { /* 存不了就算了 */ }
      try {
        if (racks.some(rackMoved)) localStorage.setItem(RACK_KEY + name, JSON.stringify(racks.map((u) => [+u.dataset.cx, +u.dataset.cy])));
        else localStorage.removeItem(RACK_KEY + name);
      } catch (e) { /* 忽略 */ }
      if (onChange) onChange(moved());
    };

    // 能不能把 u 放到 (cx, cy)：
    //   - 普通工作台（ok=1）：空格或与普通器具互换
    //   - 取杯器（home）只能去空的普通工作台，或回到自己原来的固定台；不与别的器具互换（它们不能放到固定台上）
    const canDrop = (u, cx, cy) => {
      const key = cx + "," + cy;
      const r = slots.get(key);
      if (!r) return false;
      if (u.dataset.rack) { // 增高架：地面格或空的普通工作台，每格一个
        const o = rackAt.get(key);
        if (o && o !== u) return false;
        return r.dataset.ok === "g" || (r.dataset.ok === "1" && !at.has(key));
      }
      if (rackAt.has(key)) return false; // 台上放着增高架，机器放不上去
      const home = u.dataset.home === "1";
      if (r.dataset.ok !== "1") return home && cx === +u.dataset.ox && cy === +u.dataset.oy;
      const other = at.get(key);
      if (other && other !== u) return !home && other.dataset.home !== "1";
      return true;
    };

    // 放到新格子：重设偏移，并按 y 重新插到正确的遮挡位置
    function place(u, cx, cy) {
      u.dataset.cx = cx;
      u.dataset.cy = cy;
      u.setAttribute("transform", "translate(" + (cx - +u.dataset.ox) * 100 + " " + (cy - +u.dataset.oy) * 100 + ")");
      u.dataset.y = cy * 100 + 50.01;
      const rb = u.querySelector && u.querySelector(".rb");
      if (rb) { const s = slots.get(cx + "," + cy); rb.setAttribute("transform", "translate(0 " + (s && s.dataset.ok === "1" ? -25 : 0) + ")"); }
      const parent = u.parentNode;
      const next = Array.from(parent.children).find((c) => c !== u && c.dataset.y != null && +c.dataset.y > +u.dataset.y);
      parent.insertBefore(u, next || null);
    }
    function apply(list) {
      // 先全部还原，再按存档放置
      units.forEach((u) => place(u, +u.dataset.ox, +u.dataset.oy));
      at.clear();
      units.forEach((u) => at.set(cellOf(u), u));
      for (const [ox, oy, cx, cy] of list) {
        const u = units.find((x) => +x.dataset.ox === ox && +x.dataset.oy === oy);
        if (!u || !canDrop(u, cx, cy)) continue;
        const other = at.get(cx + "," + cy);
        if (other && other !== u) continue; // 存档里的互换已经由另一条记录处理
        at.delete(cellOf(u));
        place(u, cx, cy);
        at.set(cx + "," + cy, u);
      }
    }
    try {
      const saved = JSON.parse(localStorage.getItem(KEY + name) || "[]");
      if (saved.length) apply(saved);
    } catch (e) { /* 坏存档忽略 */ }
    if (onChange) onChange(moved());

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
        '<text x="' + px + '" y="' + (py + 42) + '" text-anchor="middle" font-size="17" font-weight="700" fill="#fff" stroke="#1b2030" stroke-width="4" paint-order="stroke" stroke-linejoin="round">增高架</text></g>';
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
      try { saved = JSON.parse(localStorage.getItem(RACK_KEY + name) || "[]"); } catch (e) { /* 忽略 */ }
      while (racks.length > n) {
        const g = racks.pop();
        rackAt.delete(g.dataset.cx + "," + g.dataset.cy);
        g.remove();
      }
      for (let i = racks.length; i < n; i++) addRack(i, saved[i]);
      if (onChange) onChange(moved());
    }
    setRacks((opts && opts.racks) || 0);

    // ---- 拖动 ----
    const toSvg = (e) => {
      const p = svg.createSVGPoint();
      p.x = e.clientX;
      p.y = e.clientY;
      return p.matrixTransform(svg.getScreenCTM().inverse());
    };
    let drag = null;
    const clearMarks = () => slots.forEach((r) => r.classList.remove("can", "swap", "no"));
    const targetOf = (u, dx, dy) => {
      // 用器具中心所在的格子判断落点
      const cx = Math.floor(((+u.dataset.cx) * 100 + 50 + dx) / 100);
      const cy = Math.floor(((+u.dataset.cy) * 100 + 50 + dy) / 100);
      return [cx, cy];
    };
    svg.addEventListener("pointerdown", (e) => {
      const u = e.target.closest && e.target.closest(".unit[data-drag]");
      if (!u || e.button > 0) return;
      e.preventDefault();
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
      if (!drag) return;
      const p = toSvg(e);
      drag.dx = p.x - drag.start.x;
      drag.dy = p.y - drag.start.y;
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
    svg.addEventListener("pointerup", (e) => end(e, false));
    svg.addEventListener("pointercancel", (e) => end(e, true));

    return {
      setRacks,
      reset() {
        apply([]);
        const n = racks.length;
        setRacks(0);
        try { localStorage.removeItem(KEY + name); localStorage.removeItem(RACK_KEY + name); } catch (e) { /* 忽略 */ }
        setRacks(n);
        if (onChange) onChange(0);
      },
    };
  }

  const api = { mount };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SubwayMapEdit = api;
})(typeof window !== "undefined" ? window : globalThis);
