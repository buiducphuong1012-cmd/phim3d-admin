/* Trang tập của một phim: /phim/<id>
   Đổi thứ tự, đổi số, tách/gộp phần chỉ đổi trên trang (biến eps), bấm "Lưu thay đổi" mới ghi, tất cả trong một lần. */
"use strict";
const movieId = +location.pathname.split("/")[2], URL_EP = `/api/movies/${movieId}/episodes`;
let film = null, webUrl = "", current = null, saving = false, saveErr = "";
let eps = [];  // mọi tập: {key: "phần/số" đang có trong database, season0, number0: số cũ, season, number: số trên trang, ep}
const byKey = k => eps.find(x => x.key === k);
const inSeason = s => eps.filter(x => x.season === s).sort((a, b) => a.number - b.number);
const seasons = () => [...new Set(eps.map(x => x.season))].sort((a, b) => a - b);
const isMoved = x => x.season !== x.season0 || x.number !== x.number0;
const nameOf = x => !x.ep.name || x.ep.name === "Tập " + x.number0 ? "Tập " + x.number : x.ep.name;  // tên mặc định đổi theo số, giống server
const link = u => /^https?:\/\//.test(u || "") ? `<a href="${esc(u)}" target="_blank" rel="noopener">Mở video</a>` : '<span class="mute">Chưa có link video</span>';
const UP = ICON('<path d="M10 16V4M5 9l5-5 5 5"/>'), DOWN = ICON('<path d="M10 4v12M5 11l5 5 5-5"/>');

function rowHtml(x, i, list, dirty) {
  const e = x.ep, at = `phần ${x.season} tập ${x.number}`, lock = dirty ? 'disabled title="Lưu hoặc bỏ thay đổi số tập trước"' : "";
  return `<div class="ep ${e.hidden ? "off" : ""} ${isMoved(x) ? "moved" : ""}">
    <div class="no"><button type="button" class="o" data-up="${x.key}" aria-label="Đưa ${at} lên" ${i ? "" : "disabled"}>${UP}</button><input type="number" min="1" max="5000" value="${x.number}" data-number="${x.key}" aria-label="Số tập của ${esc(nameOf(x))}"><button type="button" class="o" data-down="${x.key}" aria-label="Đưa ${at} xuống" ${i < list.length - 1 ? "" : "disabled"}>${DOWN}</button></div>
    <div class="t"><b>${esc(nameOf(x))}</b><span class="small">${link(e.video_url)}${isMoved(x) ? ` · trước là phần ${x.season0} tập ${x.number0}` : ""}</span></div>
    <span><span class="lb">Thời lượng: </span>${e.duration_min ? num(e.duration_min) + " phút" : "–"}</span>
    <span>${e.hidden ? '<span class="chip y">Tạm ẩn</span>' : '<span class="chip g">Đang hiện</span>'}</span>
    <div class="bt"><button type="button" class="o sm" data-edit="${x.key}" aria-label="Sửa ${at}" ${lock}>Sửa</button><button type="button" class="o sm" data-hide="${x.key}" aria-label="${e.hidden ? "Hiện lại" : "Tạm ẩn"} ${at}" ${lock}>${e.hidden ? "Hiện lại" : "Tạm ẩn"}</button></div></div>`;
}
function draw() {
  const off = eps.filter(x => x.ep.hidden).length, moved = eps.filter(isMoved).length;
  document.title = `${film.title} · Phim3D Admin`;
  const note = film.hidden ? "Cả phim đang tạm ẩn nên web không hiện tập nào." : eps.length && off === eps.length ? "Mọi tập đều tạm ẩn nên web không hiện phim này." : "";
  $("body").innerHTML = `<div><a class="back" href="/phim">‹ Danh sách phim</a><h1>${esc(film.title)}</h1>
    <span class="small mute">${num(eps.length)} tập${off ? `, ${num(off)} đang ẩn` : ""}${webUrl && !note && eps.length ? ` · <a href="${esc(webUrl)}/phim/${encodeURIComponent(film.slug)}" target="_blank" rel="noopener">Xem trên web</a>` : ""}</span>
    ${eps.length ? '<p class="mute small" style="margin:10px 0 0">Đổi thứ tự: bấm mũi tên hoặc gõ số mới vào ô số tập, các tập khác tự dồn theo. Chia phim thành nhiều phần: bấm <b>Tách / chuyển phần</b>.</p>' : ""}</div>
    ${note ? `<p class="note">${note}</p>` : ""}
    ${seasons().map(s => {
      const list = inSeason(s), gap = list.some((x, i) => x.number !== i + 1);
      return `<section><div class="head"><h2>Phần ${s} <span class="mute small">· ${num(list.length)} tập</span></h2><div class="bt">${gap ? `<button type="button" class="o sm" data-renumber="${s}">Đánh số lại từ 1</button>` : ""}<button type="button" class="sm" data-split="${s}">Tách / chuyển phần</button></div></div>
      <div class="ep hd"><span>Số tập</span><span>Tên tập</span><span>Thời lượng</span><span>Trạng thái</span><span></span></div>
      ${list.map((x, i) => rowHtml(x, i, list, moved)).join("")}</section>`;
    }).join("") || '<section><p class="empty">Phim chưa có tập nào. Thêm tập ở trang crawler.</p></section>'}`;
  // Thanh lưu không vẽ lại: gõ số xong bấm thẳng Lưu thì nút vẫn còn đó
  $("savebar").hidden = !moved; $("saveText").textContent = `${num(moved)} tập đổi số`; $("saveErr").textContent = saveErr;
  $("savebar").querySelectorAll("button").forEach(b => { b.disabled = saving; });
}
async function load() {
  try {
    film = await api(URL_EP); saveErr = "";
    eps = film.seasons.flatMap(s => s.episodes.map(ep => ({key: `${s.number}/${ep.number}`, season0: s.number, number0: ep.number, season: s.number, number: ep.number, ep})));
    draw();
  } catch (e) { $("body").innerHTML = fail(e); $("savebar").hidden = true; }
}

/* ---------- Đổi thứ tự, đổi số (chưa lưu) ---------- */
/** Đưa tập x tới số n trong phần của nó. n chưa có tập: nhận số đó. n đã có tập: chen vào, các tập ở giữa dồn đi một chỗ. */
function moveTo(x, n) {
  const list = inSeason(x.season), slots = list.map(y => y.number), to = slots.indexOf(n);
  if (to < 0) { x.number = n; return; }
  list.splice(list.indexOf(x), 1);
  list.splice(to, 0, x);
  list.forEach((y, i) => { y.number = slots[i]; });
}
function step(x, d) {
  const list = inSeason(x.season), other = list[list.indexOf(x) + d];
  if (other) moveTo(x, other.number);
}
async function save() {
  saving = true; saveErr = ""; draw();
  try {
    await api(URL_EP + "/order", "PUT", {moves: eps.filter(isMoved).map(x => ({season: x.season0, number: x.number0, was: x.ep.video_url || "", to_season: x.season, to_number: x.number}))});
    toast("Đã lưu số tập mới"); saving = false; await load();
  } catch (e) { saving = false; saveErr = e.message; draw(); }
}
addEventListener("beforeunload", e => { if (eps.some(isMoved)) e.preventDefault(); });

/* ---------- Tách / chuyển phần: nhiều tập liền nhau sang phần khác ---------- */
let splitFrom = 0;
function plan() {  // {items: [[tập, số mới]], to, error}
  const a = +$("s_from").value, b = +$("s_to").value, to = +$("s_season").value;
  const items = inSeason(splitFrom).filter(x => x.number >= a && x.number <= b), there = inSeason(to).map(x => x.number);
  const start = Math.max(0, ...there), result = items.map((x, i) => [x, $("s_mode").value === "keep" ? x.number : start + i + 1]);
  const same = result.map(r => r[1]).filter(n => there.includes(n));
  const error = !items.length ? "Tập đầu phải đứng trước tập cuối" : !Number.isInteger(to) || to < 1 || to > 100 ? "Phần phải là số từ 1 đến 100"
    : to === splitFrom ? "Chọn một phần khác với phần đang có" : same.length ? `Phần ${to} đã có tập ${same.join(", ")}. Chọn "Đánh số lại" để nối tiếp sau tập cuối.` : result.at(-1)[1] > 5000 ? "Số tập tối đa là 5000" : "";
  return {items: result, to, error};
}
const range = ns => ns.length ? `${ns.length} tập (${ns.length > 1 && ns.at(-1) - ns[0] === ns.length - 1 ? `tập ${ns[0]} đến ${ns.at(-1)}` : "tập " + ns.join(", ")})` : "không còn tập nào";
function drawPlan() {
  const p = plan(), going = new Set(p.items.map(r => r[0]));
  $("spErr").textContent = p.error;
  $("sf").querySelector("button:not([type])").disabled = !!p.error;
  $("spPreview").hidden = !!p.error;
  if (p.error) return;
  const left = inSeason(splitFrom).filter(x => !going.has(x)).map(x => x.number), there = [...inSeason(p.to).map(x => x.number), ...p.items.map(r => r[1])].sort((a, b) => a - b);
  $("spPreview").innerHTML = `<b>Kết quả</b><br>${[[splitFrom, left], [p.to, there]].sort((a, b) => a[0] - b[0]).map(([s, ns]) => `Phần ${s}: ${range(ns)}`).join("<br>")}`;
}
function openSplit(s) {
  splitFrom = s;
  const list = inSeason(s), opts = list.map(x => `<option value="${x.number}">${x.number}${nameOf(x) === "Tập " + x.number ? "" : " · " + esc(nameOf(x))}</option>`).join("");
  $("spTitle").textContent = `Tách / chuyển tập của phần ${s}`;
  $("s_from").innerHTML = $("s_to").innerHTML = opts;
  $("s_from").value = list[Math.floor(list.length / 2)].number; $("s_to").value = list.at(-1).number;
  $("s_season").value = Math.max(...seasons()) + 1; $("s_mode").value = "new";
  drawPlan();
  openDialog($("split"));
}
$("split").addEventListener("input", drawPlan);
$("sf").addEventListener("submit", e => {
  e.preventDefault();
  const p = plan(); if (p.error) return drawPlan();
  p.items.forEach(([x, n]) => { x.season = p.to; x.number = n; });
  $("split").close(); draw();
});

/* ---------- Sửa thông tin tập ---------- */
function openEdit(x) {
  current = x;
  $("edTitle").textContent = `Sửa phần ${x.season} tập ${x.number}`;
  $("f_name").value = x.ep.name || ""; $("f_duration_min").value = x.ep.duration_min || ""; $("f_video_url").value = x.ep.video_url || "";
  $("edErr").textContent = "";
  openDialog($("edit"));
}
$("ef").addEventListener("submit", async e => {
  e.preventDefault();
  const {ep} = current, changes = {}, btn = $("ef").querySelector("button:not([type])");
  const now = {name: $("f_name").value.trim(), duration_min: +$("f_duration_min").value, video_url: $("f_video_url").value.trim()};
  for (const k in now) if (now[k] !== (ep[k] || (k === "duration_min" ? 0 : ""))) changes[k] = now[k];
  if (!Object.keys(changes).length) return $("edit").close();
  btn.disabled = true; $("edErr").textContent = "";
  try { await api(`${URL_EP}/${current.key}`, "PATCH", {...changes, was: ep.video_url || ""}); $("edit").close(); toast("Đã lưu"); await load(); }
  catch (x) { $("edErr").textContent = x.message; }
  finally { btn.disabled = false; }
});

/* ---------- Sự kiện ---------- */
main.addEventListener("change", e => {
  const x = byKey(e.target.dataset.number); if (!x) return;
  const n = +e.target.value;
  if (!Number.isInteger(n) || n < 1 || n > 5000) toast("Số tập phải từ 1 đến 5000"); else moveTo(x, n);
  draw();
});
main.addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b) return;
  const d = b.dataset;
  if ("reload" in d || "undo" in d) return load();
  if ("save" in d) return save();
  if (d.split) return openSplit(+d.split);
  if (d.renumber) { inSeason(+d.renumber).forEach((x, i) => { x.number = i + 1; }); return draw(); }
  if (d.up || d.down) {
    step(byKey(d.up || d.down), d.up ? -1 : 1); draw();
    const again = main.querySelector(d.up ? `[data-up="${d.up}"]` : `[data-down="${d.down}"]`);  // bấm liên tiếp bằng bàn phím
    (again.disabled ? again.parentNode.querySelector("button:not(:disabled)") : again)?.focus();
    return;
  }
  const x = byKey(d.edit || d.hide); if (!x) return;
  if (d.edit) return openEdit(x);
  b.disabled = true;
  try {
    await api(`${URL_EP}/${x.key}/hidden`, "PUT", {hidden: !x.ep.hidden, was: x.ep.video_url || ""});
    toast(x.ep.hidden ? "Tập đã hiện lại trên web" : "Đã ẩn tập khỏi web");
    await load();
  } catch (err) { toast(err.message); b.disabled = false; }
});
api("/api/config").then(c => { webUrl = /^https?:\/\//.test(c.web_url) ? c.web_url : ""; }).catch(() => {}).then(load);
