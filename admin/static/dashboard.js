/* Trang Dashboard: / */
"use strict";
let dash = null, topMode = "30d";
async function showDash() {
  main.innerHTML = '<p class="empty">Đang tải...</p>';
  try { dash = await api("/api/dashboard"); drawDash(); }
  catch (e) { main.innerHTML = fail(e); }
}
const tile = (label, value, note, href) => {
  const inner = `<small>${label}</small><b>${value}</b><small>${note}</small>`;
  return href ? `<a class="tile" href="${href}">${inner}</a>` : `<div class="tile">${inner}</div>`;
};
const short = (items, right) => items.length ? `<ul class="short">${items.map(m => `<li>${poster(m)}<div class="nm"><a href="/phim?${new URLSearchParams({q: m.title})}">${esc(m.title)}</a><span class="small mute">${esc(TYPES[m.type] || m.type)} · ${m.episodes} tập</span></div>${right(m)}</li>`).join("")}</ul>` : "";
function drawTop() {
  const v = dash.views, recent = topMode === "30d";
  $("top").innerHTML = short(recent ? dash.top_30d : dash.top_total, m => `<span class="n">${num(m.views)}</span>`)
    || `<p class="empty">${recent && !v.since ? "Chưa có số liệu theo ngày." : "Chưa có lượt xem nào."}</p>`;
  document.querySelectorAll("[data-top]").forEach(b => { b.classList.toggle("on", b.dataset.top === topMode); b.setAttribute("aria-pressed", b.dataset.top === topMode); });
}
function drawDash() {
  const v = dash.views, m = dash.movies, wait = "chưa có số liệu theo ngày";
  main.innerHTML = `<h1>Dashboard</h1>
  <div class="tiles">
    ${tile("Tổng lượt xem", num(v.total), "từ trước đến nay")}
    ${tile("Lượt xem hôm nay", v.since ? num(v.today) : "–", v.since ? "tính đến lúc này" : wait)}
    ${tile("Lượt xem 7 ngày", v.since ? num(v.last_7d) : "–", v.since ? "gồm cả hôm nay" : wait)}
    ${tile("Phim mới trong 7 ngày", num(m.new_7d), `${num(m.new_30d)} phim trong 30 ngày`)}
    ${tile("Tổng số phim", num(m.total), m.sample ? `gồm ${num(m.sample)} phim mẫu` : "trong database", "/phim")}
    ${tile("Đang hiện trên web", num(m.visible), "đã có tập, không bị ẩn", "/phim?state=visible")}
    ${tile("Đang tạm ẩn", num(m.hidden), "bấm để xem", "/phim?state=hidden")}
    ${tile("Chưa có tập hiện", num(m.empty), "chưa có tập hoặc ẩn hết tập", "/phim?state=empty")}
  </div>
  <section><h2>Lượt xem mỗi ngày, 30 ngày gần nhất</h2>${chart(v)}</section>
  <div class="two">
    <section><h2>Phim mới thêm</h2>${short(dash.newest, x => `<span class="small mute">${day(x.created_at)}</span>`) || '<p class="empty">Chưa có phim nào.</p>'}</section>
    <section><div class="head"><h2>Xem nhiều nhất</h2><div class="seg"><button type="button" data-top="30d">30 ngày</button><button type="button" data-top="all">Tất cả</button></div></div><div id="top"></div></section>
  </div>
  ${m.sample ? '<p class="small mute">Lượt xem không tính phim mẫu, vì số của phim mẫu được đặt sẵn.</p>' : ""}`;
  drawTop();
  bindChart(v);
}
function chart(v) {
  if (!v.since) return '<p class="empty">Chưa có số liệu theo ngày. Web bắt đầu ghi từ khi chạy bản có collection view_stats, trước đó chỉ có tổng lượt xem.</p>';
  const max = Math.max(...v.days.map(d => d.views || 0));
  // Bước chia tròn số (1, 2, 5, 10, 20...), khoảng 4 vạch
  const raw = Math.max(max / 4, 1), p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map(x => x * p).find(x => x >= raw);
  const top = Math.max(step, Math.ceil(max / step) * step);
  const grid = []; for (let y = 0; y <= top; y += step) grid.push(`<div class="g" style="bottom:${y / top * 100}%"><span>${num(y)}</span></div>`);
  return `<div class="plot" id="plot" role="img" aria-label="Biểu đồ cột lượt xem mỗi ngày, xem số ở bảng bên dưới">${grid.join("")}<div class="cols">${v.days.map((d, i) => `<div class="col" data-i="${i}"><i style="height:${(d.views || 0) / top * 100}%"></i></div>`).join("")}</div></div>
  <div class="xs" aria-hidden="true">${v.days.map((d, i) => `<span>${(v.days.length - 1 - i) % 7 === 0 ? dm(d.date) : ""}</span>`).join("")}</div>
  ${v.since > v.days[0].date ? `<p class="small mute">Bắt đầu ghi theo ngày từ ${dm(v.since)}, các ngày trước không có số liệu.</p>` : ""}
  <details><summary>Xem dạng bảng</summary><table class="days"><tr><th>Ngày</th><th>Lượt xem</th></tr>${[...v.days].reverse().filter(d => d.views !== null).map(d => `<tr><td>${dm(d.date)}</td><td>${num(d.views)}</td></tr>`).join("")}</table></details>`;
}
function bindChart(v) {
  const plot = $("plot"); if (!plot) return;
  const hide = () => plot.querySelector(".tip")?.remove();
  plot.addEventListener("pointerover", e => {
    const c = e.target.closest(".col"); if (!c) return;
    hide();
    const d = v.days[c.dataset.i], x = c.offsetLeft + c.offsetWidth / 2;
    plot.insertAdjacentHTML("beforeend", `<div class="tip">${dm(d.date)}: ${d.views === null ? "không có số liệu" : num(d.views) + " lượt xem"}</div>`);
    const tip = plot.querySelector(".tip"), half = tip.offsetWidth / 2;
    tip.style.left = Math.min(Math.max(x, half), plot.offsetWidth - half) + "px";
  });
  plot.addEventListener("pointerleave", hide);
}

main.addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  if ("reload" in b.dataset) showDash();
  else if (b.dataset.top) { topMode = b.dataset.top; drawTop(); }
});
showDash();
