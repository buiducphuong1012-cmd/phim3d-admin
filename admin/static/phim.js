/* Trang Danh sách phim: /phim?q=&type=&state=&sort=&page= */
"use strict";
const DAYS = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "Chủ nhật"];
let webUrl = "";
const row = m => `<div class="mv ${m.hidden ? "off" : ""}">${poster(m)}
  <div class="t"><b><a href="/phim/${m.id}">${esc(m.title)}</a></b><span class="small mute">${[TYPES[m.type] || m.type, m.year, m.origin_title].filter(Boolean).map(esc).join(" · ")}${!m.hidden && m.episodes > m.episodes_hidden && webUrl ? ` · <a href="${esc(webUrl)}/phim/${encodeURIComponent(m.slug)}" target="_blank" rel="noopener">Xem trên web</a>` : ""}</span></div>
  <span class="r"><span class="lb">Số tập: </span>${num(m.episodes)}${m.episodes_hidden ? `<span class="small mute"> (${num(m.episodes_hidden)} ẩn)</span>` : ""}</span><span class="r"><span class="lb">Lượt xem: </span>${num(m.views)}</span><span><span class="lb">Ngày thêm: </span>${day(m.created_at)}</span><span>${stateChip(m)}</span>
  <div class="bt"><a class="btn sm" href="/phim/${m.id}">Tập phim</a><button type="button" class="o sm" data-edit="${m.id}">Sửa</button><button type="button" class="o sm" data-hide="${m.id}">${m.hidden ? "Hiện lại" : "Tạm ẩn"}</button><button type="button" class="o sm del" data-del="${m.id}">Xoá</button></div></div>`;
const list = listPage({
  path: "/phim", api: "/api/movies", noun: "phim", empty: "Không có phim nào khớp.", row,
  head: '<div class="mv hd"><span></span><span>Phim</span><span class="r">Số tập</span><span class="r">Lượt xem</span><span>Ngày thêm</span><span>Trạng thái</span><span></span></div>',
});

async function setHidden(id, hidden) {
  await api(`/api/movies/${id}/hidden`, "PUT", {hidden});
  toast(hidden ? "Đã ẩn phim khỏi web" : "Phim đã hiện lại trên web");
  await list.load();
}

/* ---------- Sửa phim ---------- */
let editing = null;
const TEXT = ["title", "origin_title", "type", "quality", "status", "description", "poster_url", "banner_url"];
function readForm() {
  const o = {};
  TEXT.forEach(k => { o[k] = $("f_" + k).value.trim(); });
  o.year = $("f_year").value === "" ? null : +$("f_year").value;
  o.rating = $("f_rating").value === "" ? null : +$("f_rating").value;
  o.genres = $("f_genres").value.split(",").map(x => x.trim()).filter(Boolean);
  o.schedule_days = [...document.querySelectorAll("#f_days input:checked")].map(x => +x.value);
  return o;
}
async function openEdit(id) {
  const m = await api("/api/movies/" + id);
  TEXT.forEach(k => { $("f_" + k).value = m[k] ?? ""; });
  $("f_year").value = m.year ?? ""; $("f_rating").value = m.rating ?? "";
  $("f_genres").value = (m.genres || []).join(", ");
  $("f_days").innerHTML = DAYS.map((d, i) => `<label><input type="checkbox" value="${i}" ${(m.schedule_days || []).includes(i) ? "checked" : ""}>${d}</label>`).join("");
  $("edErr").textContent = "";
  editing = {id, before: readForm()};
  openDialog($("edit"));
}
$("ef").addEventListener("submit", async e => {
  e.preventDefault();
  const now = readForm(), changes = {}, btn = $("ef").querySelector("button:not([type])");
  // Chỉ gửi trường vừa đổi, để không ghi đè thứ crawler có thể vừa cập nhật (vd poster)
  for (const k in now) if (JSON.stringify(now[k]) !== JSON.stringify(editing.before[k])) changes[k] = now[k];
  if ("year" in changes && changes.year === null) { $("edErr").textContent = "Năm không được để trống"; return; }
  if ("rating" in changes && changes.rating === null) changes.rating = 0;
  if (!Object.keys(changes).length) { $("edit").close(); return; }
  btn.disabled = true; $("edErr").textContent = "";
  try { await api("/api/movies/" + editing.id, "PATCH", changes); $("edit").close(); toast("Đã lưu"); await list.load(); }
  catch (x) { $("edErr").textContent = x.message; }
  finally { btn.disabled = false; }
});

/* ---------- Xoá phim ---------- */
let deleting = null;
async function openDelete(id) {
  const r = await api(`/api/movies/${id}/related`);
  deleting = id;
  const lost = [[r.episodes, "tập phim (thông tin và link video)"], [r.comments, "bình luận"], [r.history, "mục lịch sử xem"], [r.reports, "báo lỗi"], [r.users, "tài khoản đang lưu, thích hoặc theo dõi phim này"], [r.jobs_waiting, "job đang chờ hoặc tạm dừng ở crawler (sẽ bị huỷ)"]].filter(([n]) => n);
  $("delBody").innerHTML = `<p>Xoá <b>${esc(r.title)}</b> khỏi database? <b>Không lấy lại được.</b></p>
    ${lost.length ? `<p>Mất theo phim:</p><ul>${lost.map(([n, l]) => `<li>${num(n)} ${l}</li>`).join("")}</ul>` : ""}
    <p>Số lượt xem của phim này cũng bị trừ khỏi dashboard.</p>
    ${r.hf_files ? `<p class="note">${num(r.hf_files)} file video trên Hugging Face <b>không bị xoá</b> và vẫn tốn dung lượng: ${r.hf_folders.map(f => `<code>${esc(f)}</code>`).join(", ")}</p>` : ""}`;
  $("delErr").textContent = r.jobs_running ? "Crawler đang tải hoặc upload tập của phim này, chưa xoá được." : "";
  $("delGo").disabled = !!r.jobs_running;
  $("delHide").hidden = !!list.items.find(m => m.id === id)?.hidden;
  openDialog($("del"));
}
$("delGo").addEventListener("click", async () => {
  $("delGo").disabled = true; $("delErr").textContent = "";
  try { await api("/api/movies/" + deleting, "DELETE"); $("del").close(); toast("Đã xoá phim"); await list.load(); }
  catch (x) { $("delErr").textContent = x.message; $("delGo").disabled = false; }
});
$("delHide").addEventListener("click", async () => {
  try { await setHidden(deleting, true); $("del").close(); } catch (x) { $("delErr").textContent = x.message; }
});

/* ---------- Sự kiện ---------- */
$("f_type").innerHTML = Object.entries(TYPES).map(([v, l]) => `<option value="${v}">${l}</option>`).join("");
document.querySelector("[data-f=type]").insertAdjacentHTML("beforeend", $("f_type").innerHTML);
main.addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b) return;
  const {edit, hide, del} = b.dataset;
  if (!edit && !hide && !del) return;
  b.disabled = true;
  try {
    if (edit) await openEdit(+edit);
    else if (del) await openDelete(+del);
    else await setHidden(+hide, !list.items.find(m => m.id === +hide).hidden);
  } catch (x) { toast(x.message); }
  b.disabled = false;
});
api("/api/config").then(c => { webUrl = /^https?:\/\//.test(c.web_url) ? c.web_url : ""; }).catch(() => {}).then(() => list.load());
