"use strict";
/* Dùng chung cho mọi trang: menu, gọi API, vài hàm hiển thị. Mỗi trang nạp file này trước, rồi nạp file JS riêng.
   Màu sáng/tối: xem theme.js. Thêm trang mới: tạo pages/<tên>.html + static/<tên>.js, thêm một dòng vào MENU dưới đây và vào PAGES trong main.py. */
const ICON = d => `<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const MENU = [
  ["/", "Dashboard", ICON('<path d="M3 17V9M8 17V3M13 17v-6M18 17V6"/>')],
  ["/phim", "Danh sách phim", ICON('<rect x="2.5" y="3.5" width="15" height="13" rx="2"/><path d="M6.5 3.5v13M13.5 3.5v13M2.5 10h15"/>')],
  ["/nguoi-dung", "Người dùng", ICON('<circle cx="7.5" cy="6.5" r="3"/><path d="M2 17a5.5 5.5 0 0 1 11 0M13 3.8a3 3 0 0 1 0 5.4M15 12.2a5.5 5.5 0 0 1 3 4.8"/>')],
];
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const num = n => Number(n || 0).toLocaleString("vi-VN");
const TZ = "Asia/Ho_Chi_Minh";
const day = iso => iso ? new Date(iso).toLocaleDateString("vi-VN", {timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric"}) : "";
const dm = d => d.slice(8) + "/" + d.slice(5, 7);  // "2026-12-22" -> "22/12"
const TYPES = {bo: "Phim bộ", le: "Phim lẻ", "3d": "Phim 3D", hh: "Hoạt hình"};
const main = $("main");

let tt;
function toast(x) { const el = $("toast"); el.textContent = x; el.classList.add("show"); clearTimeout(tt); tt = setTimeout(() => el.classList.remove("show"), 3000); }

async function api(url, method = "GET", body) {
  let r;
  try {
    r = await fetch(url, {method, headers: body ? {"Content-Type": "application/json"} : {}, body: body && JSON.stringify(body)});
  } catch (_) { throw new Error("Không kết nối được trang admin. Kiểm tra admin còn chạy không."); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const d = j.detail;
    throw new Error(Array.isArray(d) ? d.map(x => String(x.msg).replace(/^Value error, /, "")).join("; ") : d || `Lỗi ${r.status}`);
  }
  return j;
}

const poster = m => m.poster_url ? `<img class="ps" src="${esc(m.poster_url)}" alt="" loading="lazy">` : '<span class="ps"></span>';
const stateChip = m => (m.hidden ? '<span class="chip y">Tạm ẩn</span>' : m.episodes > m.episodes_hidden ? '<span class="chip g">Đang hiện</span>' : m.episodes ? '<span class="chip y">Ẩn hết tập</span>' : '<span class="chip">Chưa có tập</span>')
  + (m.sample ? ' <span class="chip">Mẫu</span>' : "");
const fail = e => `<section><p class="empty">${esc(e.message)}</p><div class="acts" style="justify-content:center"><button type="button" class="o" data-reload>Thử lại</button></div></section>`;

/* ---------- Menu dọc. Màn hẹp: ẩn đi, mở bằng nút ☰ ---------- */
$("side").innerHTML = `<div class="logo">Phim<b>3D</b><span>Admin</span></div>
  <nav aria-label="Menu chính">${MENU.map(([href, label, icon]) => `<a href="${href}" ${href === location.pathname || (href !== "/" && location.pathname.startsWith(href + "/")) ? 'class="on" aria-current="page"' : ""}>${icon}${label}</a>`).join("")}</nav>
  <button type="button" id="theme"></button>`;
const drawTheme = () => {  // nút ghi giao diện sẽ chuyển sang
  $("theme").innerHTML = Theme.get() === "light" ? ICON('<path d="M16.5 12A7 7 0 0 1 8 3.5a7 7 0 1 0 8.5 8.5z"/>') + "Giao diện tối"
    : ICON('<circle cx="10" cy="10" r="3.5"/><path d="M10 2v1.5M10 16.5V18M2 10h1.5M16.5 10H18M4.3 4.3l1.1 1.1M14.6 14.6l1.1 1.1M4.3 15.7l1.1-1.1M14.6 5.4l1.1-1.1"/>') + "Giao diện sáng";
};
drawTheme();
addEventListener("themechange", drawTheme);
$("theme").addEventListener("click", () => Theme.toggle());
$("side").insertAdjacentHTML("beforebegin", `<div class="bar"><button type="button" class="o" id="menu" aria-label="Mở menu" aria-controls="side" aria-expanded="false">${ICON('<path d="M3 5h14M3 10h14M3 15h14"/>')}</button><div class="logo">Phim<b>3D</b><span>Admin</span></div></div>`);
$("side").insertAdjacentHTML("afterend", '<div class="shade" id="shade"></div>');
function openMenu(on) {
  document.body.classList.toggle("menu", on);
  $("menu").setAttribute("aria-expanded", on);
  on ? $("side").querySelector("a").focus() : $("menu").focus();
}
$("menu").addEventListener("click", () => openMenu(true));
$("shade").addEventListener("click", () => openMenu(false));
addEventListener("keydown", e => { if (e.key === "Escape" && document.body.classList.contains("menu")) openMenu(false); });

/* ---------- Popup (<dialog>) ----------
   Mọi popup tự có nút ✕ ghim trên cùng, cuộn nội dung vẫn thấy. Mở bằng openDialog(d). Đóng bằng ✕, nút có data-close hoặc Esc:
   nếu ô nhập đã bị sửa mà chưa lưu thì hỏi lại trước. Lưu xong thì gọi d.close(), không hỏi.
   Popup có data-noask thì không hỏi. */
document.body.insertAdjacentHTML("beforeend", `<dialog id="ask" aria-labelledby="askTitle"><h2 id="askTitle"></h2><p id="askText"></p>
  <div class="acts"><button type="button" class="o" id="askNo" data-close autofocus></button><button type="button" id="askYes"></button></div></dialog>`);
/** Hỏi lại trước khi làm. Trả về true nếu bấm nút đồng ý. */
function ask({title, text, yes, no, danger}) {
  $("askTitle").textContent = title; $("askText").textContent = text; $("askNo").textContent = no; $("askYes").textContent = yes;
  $("askYes").className = danger ? "danger" : "";
  return new Promise(done => {
    let ok = false;
    $("askYes").onclick = () => { ok = true; $("ask").close(); };
    $("ask").addEventListener("close", () => done(ok), {once: true});
    $("ask").showModal();
  });
}
const values = d => JSON.stringify([...d.querySelectorAll("input,select,textarea")].map(x => x.type === "checkbox" ? x.checked : x.value));
function openDialog(d) { d.dataset.before = values(d); d.showModal(); d.scrollTop = 0; }
async function closeDialog(d) {
  if (d.id === "ask" || "noask" in d.dataset || values(d) === d.dataset.before
    || await ask({title: "Bỏ thay đổi?", text: "Nội dung vừa sửa chưa được lưu.", yes: "Bỏ thay đổi", no: "Sửa tiếp", danger: true})) d.close();
}
document.querySelectorAll("dialog").forEach(d => {
  const h = d.querySelector("h2"), bar = document.createElement("div");
  bar.className = "dh"; h.replaceWith(bar);
  bar.append(h);
  bar.insertAdjacentHTML("beforeend", `<button type="button" class="o x" data-close aria-label="Đóng" title="Đóng (Esc)">${ICON('<path d="M5 5l10 10M15 5L5 15"/>')}</button>`);
  // Esc: chặn cả phím lẫn sự kiện cancel (nút Back trên Android), để không đóng thẳng khi đang sửa dở
  d.addEventListener("keydown", e => { if (e.key === "Escape" && !e.isComposing) { e.preventDefault(); e.stopPropagation(); closeDialog(d); } });
  d.addEventListener("cancel", e => { if (e.target === d) { e.preventDefault(); closeDialog(d); } });
});
document.addEventListener("click", e => { const b = e.target.closest("[data-close]"); if (b) closeDialog(b.closest("dialog")); });

/* ---------- Trang danh sách: ô tìm #q, bộ lọc [data-f], bảng trong #list, phân trang ----------
   Bộ lọc nằm trên thanh địa chỉ (không tải lại cả trang), nên tải lại, bấm Back hay gửi link đều đúng. */
function listPage({path, api: url, noun, head, row, empty}) {
  let params = new URLSearchParams(), turn = 0, qt;  // turn: bỏ kết quả của lần tải cũ nếu đã đổi bộ lọc
  const link = (changes, keepPage) => {
    const p = new URLSearchParams(params);
    if (!keepPage) p.delete("page");
    for (const [k, v] of Object.entries(changes)) v ? p.set(k, v) : p.delete(k);
    return path + (p.size ? "?" + p : "");
  };
  const go = (to, replace) => { history[replace ? "replaceState" : "pushState"](null, "", to); return self.load(); };
  const self = {
    items: [],
    async load() {
      const t = ++turn;
      params = new URLSearchParams(location.search);
      if (document.activeElement !== $("q")) $("q").value = params.get("q") || "";
      document.querySelectorAll("[data-f]").forEach(s => { s.value = params.get(s.dataset.f) || ""; });
      try {
        const j = await api(url + "?" + params);
        if (t !== turn) return;
        const pages = Math.max(1, Math.ceil(j.total / j.limit));
        if (j.page > pages) return go(link({page: pages > 1 ? pages : ""}, true), true);  // vừa xoá dòng cuối của trang
        self.items = j.items;
        $("list").innerHTML = j.items.length ? `<div class="head"><span class="mute small">${num(j.total)} ${noun}</span></div>${head}${j.items.map(row).join("")}
          ${pages > 1 ? `<div class="pg"><button type="button" class="o sm" data-page="${j.page - 1}" ${j.page > 1 ? "" : "disabled"}>Trước</button><span>Trang ${j.page}/${pages}</span><button type="button" class="o sm" data-page="${j.page + 1}" ${j.page < pages ? "" : "disabled"}>Sau</button></div>` : ""}`
          : `<p class="empty">${empty}</p>`;
      } catch (e) { if (t === turn) $("list").innerHTML = fail(e); }
    },
  };
  $("q").addEventListener("input", () => { clearTimeout(qt); qt = setTimeout(() => go(link({q: $("q").value.trim()}), true), 300); });
  main.addEventListener("change", e => { const f = e.target.dataset.f; if (f) go(link({[f]: e.target.value})); });
  main.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    if ("reload" in b.dataset) self.load();
    else if (b.dataset.page) { go(link({page: b.dataset.page > 1 ? b.dataset.page : ""}, true)); scrollTo(0, 0); }
  });
  addEventListener("popstate", () => self.load());
  return self;
}
