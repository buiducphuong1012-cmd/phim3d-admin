/* Giao diện sáng/tối. Nạp trong <head>, trước khi trang được vẽ, để không nháy màu.
   Chưa chọn thì theo cài đặt của máy; bấm nút trong menu thì nhớ lựa chọn trên trình duyệt này. */
"use strict";
const Theme = (() => {
  const KEY = "p3admin_theme", sys = matchMedia("(prefers-color-scheme: light)");
  const saved = () => { try { return localStorage.getItem(KEY); } catch (_) { return null; } };
  const apply = () => {
    const s = saved();
    document.documentElement.dataset.theme = s === "light" || s === "dark" ? s : sys.matches ? "light" : "dark";
    dispatchEvent(new Event("themechange"));
  };
  sys.addEventListener("change", apply);
  addEventListener("storage", e => { if (e.key === KEY) apply(); });  // đổi ở tab khác
  apply();
  return {
    get: () => document.documentElement.dataset.theme,
    toggle() {
      const t = this.get() === "light" ? "dark" : "light";
      try { localStorage.setItem(KEY, t); } catch (_) {}
      apply();
      document.documentElement.dataset.theme = t;  // kể cả khi trình duyệt chặn localStorage
    },
  };
})();
