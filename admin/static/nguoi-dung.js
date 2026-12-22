/* Trang Người dùng: /nguoi-dung?q=&state=&sort=&page= */
"use strict";
const list = listPage({
  path: "/nguoi-dung", api: "/api/users", noun: "người dùng", empty: "Không có người dùng nào khớp.",
  head: '<div class="us hd"><span>Người dùng</span><span>Ngày đăng ký</span><span>Xem phim gần nhất</span><span>Trạng thái</span><span></span></div>',
  row: u => `<div class="us ${u.blocked ? "off" : ""}"><div class="t"><b>${esc(u.name)}</b><span class="small mute">${esc(u.email)}</span></div>
    <span><span class="lb">Ngày đăng ký: </span>${day(u.created_at)}</span><span><span class="lb">Xem phim gần nhất: </span>${day(u.last_watch) || "–"}</span>
    <span>${u.blocked ? '<span class="chip r">Bị chặn</span>' : '<span class="chip g">Hoạt động</span>'}</span>
    <div class="bt"><button type="button" class="o sm" data-edit="${u.id}">Sửa</button><button type="button" class="o sm ${u.blocked ? "" : "del"}" data-block="${u.id}">${u.blocked ? "Bỏ chặn" : "Chặn"}</button></div></div>`,
});
const find = id => list.items.find(u => u.id === id);
let current = null;

/* ---------- Sửa ---------- */
$("uf").addEventListener("submit", async e => {
  e.preventDefault();
  const changes = {}, btn = $("uf").querySelector("button:not([type])");
  for (const k of ["name", "email"]) { const v = $("f_" + k).value.trim(); if (v !== current[k]) changes[k] = v; }
  if (!Object.keys(changes).length) { $("edit").close(); return; }
  btn.disabled = true; $("edErr").textContent = "";
  try { await api("/api/users/" + current.id, "PATCH", changes); $("edit").close(); toast("Đã lưu"); await list.load(); }
  catch (x) { $("edErr").textContent = x.message; }
  finally { btn.disabled = false; }
});

/* ---------- Chặn: hỏi lại trước. Bỏ chặn thì làm luôn ---------- */
async function setBlocked(id, blocked) {
  await api(`/api/users/${id}/blocked`, "PUT", {blocked});
  toast(blocked ? "Đã chặn người dùng" : "Đã bỏ chặn");
  await list.load();
}
$("blockGo").addEventListener("click", async () => {
  $("blockGo").disabled = true; $("blErr").textContent = "";
  try { await setBlocked(current.id, true); $("block").close(); }
  catch (x) { $("blErr").textContent = x.message; }
  finally { $("blockGo").disabled = false; }
});

main.addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b) return;
  const {edit, block} = b.dataset;
  if (!edit && !block) return;
  current = find(edit || block);
  if (edit) {
    $("f_name").value = current.name; $("f_email").value = current.email; $("edErr").textContent = "";
    openDialog($("edit"));
  } else if (!current.blocked) {
    $("blWho").textContent = `${current.name} (${current.email})`; $("blErr").textContent = "";
    openDialog($("block"));
  } else {
    b.disabled = true;
    try { await setBlocked(current.id, false); } catch (x) { toast(x.message); b.disabled = false; }
  }
});
list.load();
