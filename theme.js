/* 白天 / 夜间 / 护眼 主题切换。放在 <head> 里同步执行，避免加载时闪一下。 */
(function () {
  var KEY = "ftc-theme";
  var THEMES = [["dark", "🌙", "夜间"], ["light", "☀️", "白天"], ["eye", "🍃", "护眼"]];
  function get() {
    try { var v = localStorage.getItem(KEY); if (v) return v; } catch (e) {}
    return "dark";
  }
  function apply(t) { document.documentElement.setAttribute("data-theme", t); }
  apply(get());
  function build() {
    var box = document.createElement("div");
    box.id = "themeSw";
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", "主题");
    THEMES.forEach(function (x) {
      var b = document.createElement("button");
      b.type = "button";
      b.dataset.t = x[0];
      b.title = x[2] + "模式";
      b.innerHTML = x[1] + "<span> " + x[2] + "</span>";
      b.onclick = function () {
        try { localStorage.setItem(KEY, x[0]); } catch (e) {}
        apply(x[0]); mark();
      };
      box.appendChild(b);
    });
    function mark() {
      var cur = get();
      Array.prototype.forEach.call(box.children, function (b) { b.classList.toggle("on", b.dataset.t === cur); });
    }
    mark();
    document.body.appendChild(box);
  }
  if (document.body) build(); else document.addEventListener("DOMContentLoaded", build);
})();
