"""Tập của một phim: sửa, đổi số tập, đổi thứ tự, tách/gộp phần, tạm ẩn.

Tập nằm trong `movies.seasons[].episodes[]`. Lịch sử xem, thông báo, bình luận, báo lỗi và job của crawler trỏ tới tập
bằng (phần, tập), không có id riêng, nên đổi số tập thì phải đổi cả ở những chỗ đó (xem _follow).
"""
import asyncio
from datetime import timedelta

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, field_validator

from .db import db, transaction
from .movies import RUNNING, WAITING, _get

router = APIRouter(prefix="/api/movies/{movie_id}/episodes")


def _places(seasons: list[dict] | None) -> set[tuple]:
    """Các số đang có tập, dạng (phần, tập)."""
    return {(s["number"], e["number"]) for s in seasons or [] for e in s.get("episodes") or []}


@router.get("")
async def list_episodes(movie_id: int):
    m = await _get(movie_id)
    keep = ("number", "name", "duration_min", "video_url")
    return {"id": m["id"], "slug": m["slug"], "title": m["title"], "hidden": m.get("hidden") is True, "seasons": [
        {"number": s["number"], "episodes": [{**{k: e.get(k) for k in keep}, "hidden": e.get("hidden") is True}
                                             for e in sorted(s["episodes"], key=lambda e: e["number"])]}
        for s in sorted(m.get("seasons") or [], key=lambda s: s["number"]) if s.get("episodes")]}


async def _change(movie_id: int, was: dict[tuple, str | None], change, session=None):
    """Đọc phim, gọi change(seasons, {(phần, số): tập}) để sửa rồi ghi lại, với điều kiện chưa ai ghi vào giữa.

    was: {(phần, số): link video mà người dùng đang nhìn thấy}, để không sửa nhầm khi số đó vừa được đổi sang tập khác.

    Crawler cũng ghi `seasons` có điều kiện theo `updated_at`, nên phải đổi `updated_at` để crawler không ghi đè bản cũ
    lên. Chỉ tăng 1 mili giây: web dùng trường này để xếp "phim mới", sửa tập không được đẩy phim lên đầu.
    """
    for turn in range(10):
        await asyncio.sleep(turn * 0.02)  # lần đầu không chờ
        m = await db().movies.find_one({"id": movie_id}, {"seasons": 1, "updated_at": 1}, session=session)
        if not m:
            raise HTTPException(404, "Không tìm thấy phim (có thể đã bị xoá)")
        seasons, at = m.get("seasons") or [], m.get("updated_at")
        eps = {(s["number"], e["number"]): e for s in seasons for e in s.get("episodes") or [] if (s["number"], e["number"]) in was}
        if any(p not in eps or (url is not None and url != (eps[p].get("video_url") or "")) for p, url in was.items()):
            raise HTTPException(409, "Tập phim vừa được thay đổi ở nơi khác. Tải lại trang rồi làm lại.")
        change(seasons, eps)
        new = {"seasons": seasons, **({"updated_at": at + timedelta(milliseconds=1)} if at else {})}
        r = await db().movies.update_one({"id": movie_id, "updated_at": at}, {"$set": new}, session=session)
        if r.matched_count:
            return
    raise HTTPException(409, "Crawler đang ghi liên tục vào phim này. Thử lại sau ít giây.")


class HiddenIn(BaseModel):
    hidden: bool
    was: str | None = None


@router.put("/{season}/{number}/hidden")
async def set_hidden(movie_id: int, season: int, number: int, body: HiddenIn):
    def change(seasons, eps):
        if body.hidden:
            eps[season, number]["hidden"] = True
        else:
            eps[season, number].pop("hidden", None)

    await _change(movie_id, {(season, number): body.was}, change)
    return {"ok": True}


class EpisodeEdit(BaseModel):
    """Chỉ những trường được gửi lên mới bị ghi, trường khác giữ nguyên."""
    was: str | None = None
    name: str = Field("", min_length=1, max_length=100)
    duration_min: int = Field(0, ge=0, le=1440)
    video_url: str = Field("", max_length=2000)

    @field_validator("name")
    @classmethod
    def name_ok(cls, v):
        if not v.strip():
            raise ValueError("Tên tập không được để trống")
        return v.strip()

    @field_validator("video_url")
    @classmethod
    def url_ok(cls, v):
        if not v.strip().startswith(("http://", "https://")):
            raise ValueError("Link video phải bắt đầu bằng http:// hoặc https://")
        return v.strip()


@router.patch("/{season}/{number}")
async def edit_episode(movie_id: int, season: int, number: int, body: EpisodeEdit):
    """Sửa thông tin một tập. Đổi số tập thì dùng set_order."""
    fields = body.model_dump(exclude_unset=True, exclude={"was"})
    if fields:
        await _change(movie_id, {(season, number): body.was}, lambda seasons, eps: eps[season, number].update(fields))
    return {"ok": True}


class Move(BaseModel):
    season: int
    number: int
    was: str | None = None
    to_season: int = Field(ge=1, le=100)      # giới hạn giống crawler
    to_number: int = Field(ge=1, le=5000)


class OrderIn(BaseModel):
    moves: list[Move] = Field(min_length=1, max_length=2000)


@router.put("/order")
async def set_order(movie_id: int, body: OrderIn):
    """Đổi số nhiều tập một lần (đổi thứ tự, tách/gộp phần). Được hết hoặc không đổi gì."""
    moves = {(m.season, m.number): (m.to_season, m.to_number) for m in body.moves}
    if len(moves) != len(body.moves) or len(set(moves.values())) != len(moves):
        raise HTTPException(422, "Danh sách có hai tập trùng số")
    was = {(m.season, m.number): m.was for m in body.moves}
    moves = {a: b for a, b in moves.items() if a != b}
    if moves:
        await transaction(lambda session: _rearrange(movie_id, moves, was, session))
    return {"ok": True}


async def _rearrange(movie_id: int, moves: dict[tuple, tuple], was: dict, session):
    """Đổi (phần, tập) theo moves {số cũ: số mới}. Mọi điều kiện được kiểm tra trước khi ghi."""
    jobs = db().jobs
    taken = _places((await _get(movie_id)).get("seasons"))
    free = [b for b in moves.values() if b not in moves]  # số mới mà trước đó không thuộc tập nào trong moves
    for b in free:
        if b in taken:
            raise HTTPException(409, f"Phần {b[0]} đã có tập {b[1]}. Tải lại trang rồi làm lại.")
    running = await jobs.find_one({**_at(movie_id, [*moves, *free]), "status": {"$in": RUNNING}}, session=session)
    if running:
        raise HTTPException(409, f"Crawler đang tải hoặc upload phần {running['season']} tập {running['episode']}. "
                                 "Chờ xong (hoặc tạm dừng job ở crawler) rồi đổi số.")
    waiting = free and await jobs.find_one({**_at(movie_id, free), "status": {"$in": WAITING}}, session=session)
    if waiting:
        raise HTTPException(409, f"Crawler đang có job chờ tải phần {waiting['season']} tập {waiting['episode']}. Huỷ job đó ở crawler rồi đổi số.")
    names: dict[tuple, tuple] = {}

    def change(seasons, eps):
        if _places(seasons) & set(free):
            raise HTTPException(409, "Phim vừa có thêm tập mới. Tải lại trang rồi làm lại.")
        for s in seasons:
            s["episodes"] = [e for e in s.get("episodes") or [] if (s["number"], e["number"]) not in moves]
        by_number = {s["number"]: s for s in seasons}
        for a, b in moves.items():
            ep, before = eps[a], eps[a].get("name", "")
            if ep.get("name") == f"Tập {a[1]}":  # tên mặc định đổi theo số mới, tên tự đặt giữ nguyên
                ep["name"] = f"Tập {b[1]}"
            ep["number"] = b[1]
            names[a] = before, ep.get("name", "")
            date = ep.get("release_date") or by_number[a[0]].get("release_date", "")
            if a[0] != b[0] and date:  # sang phần khác: ghi ngày đang hiện vào tập, không thì web hiện ngày của phần mới
                ep["release_date"] = date
            if b[0] not in by_number:
                by_number[b[0]] = {"number": b[0], "release_date": date, "episodes": []}
                seasons.append(by_number[b[0]])
            by_number[b[0]]["episodes"].append(ep)
        for s in seasons:
            s["episodes"].sort(key=lambda e: e["number"])
        seasons.sort(key=lambda s: s["number"])

    await _change(movie_id, {a: was.get(a) for a in moves}, change, session)
    await _follow(movie_id, moves, free, names, session)


def _at(movie_id: int, places: list[tuple]) -> dict:
    """Điều kiện tìm bản ghi thuộc một trong các (phần, tập)."""
    by_season: dict[int, list[int]] = {}
    for s, n in places:
        by_season.setdefault(s, []).append(n)
    return {"movie_id": movie_id, "$or": [{"season": s, "episode": {"$in": n}} for s, n in by_season.items()]}


async def _follow(movie_id: int, moves: dict[tuple, tuple], free: list[tuple], names: dict, session):
    """Đổi (phần, tập) ở mọi nơi trỏ tới tập, để lịch sử xem, thông báo... vẫn đi theo đúng video."""
    d, code = db(), lambda p: p[0] * 10_000 + p[1]
    here = {"$add": [{"$multiply": ["$season", 10_000]}, "$episode"]}
    switch = lambda pairs, value, default: {"$switch": {
        "branches": [{"case": {"$eq": [here, code(a)]}, "then": value(a, b)} for a, b in pairs.items()], "default": default}}
    flip = lambda pairs: {"season": switch(pairs, lambda a, b: b[0], "$season"), "episode": switch(pairs, lambda a, b: b[1], "$episode")}

    # Job lỗi/đã huỷ của số vừa được dùng: bấm Thử lại sẽ thay mất tập vừa chuyển tới, crawler đọc `conflict` để từ chối
    if free:
        why = "Số tập này giờ là tập khác (admin đã đổi số tập). Muốn tải link này thì tạo job mới với số tập khác."
        await d.jobs.update_many({**_at(movie_id, free), "status": {"$in": ["failed", "cancelled"]}},
                                 {"$set": {"conflict": why, "error": why}}, session=session)
    await d.jobs.update_many(_at(movie_id, list(moves)), [{"$set": flip(moves)}], session=session)

    # Bản ghi còn sót của số trước đây không có tập thì chuyển sang số vừa bỏ trống, để không gắn nhầm vào tập mới tới
    left = set(moves) - set(moves.values())
    full = {**moves, **dict(zip(free, sorted(left)))}
    here_any = _at(movie_id, list(full))
    for name in ("comments", "reports"):
        await d[name].update_many(here_any, [{"$set": flip(full)}], session=session)
    # Nội dung thông báo do crawler viết: "Đã có Tập 3 (Phần 1)", có thể có từ trước khi tập được đặt tên riêng
    text = lambda name, p: {"$literal": f"Đã có {name} (Phần {p[0]})"}
    new_text = switch(full, lambda a, b: {"$cond": [{"$in": ["$text", [text(names[a][0], a), text(f"Tập {a[1]}", a)]]}, text(names[a][1], b), "$text"]}
                      if a in names else "$text", "$text")
    await d.notifications.update_many(here_any, [{"$set": {**flip(full), "text": new_text}}], session=session)
    # history có index duy nhất theo (user, phim, phần, tập): ghi số mới dạng âm trước để không đụng nhau, rồi đổi lại
    await d.history.update_many(here_any, [{"$set": {"episode": switch(full, lambda a, b: -code(b), "$episode")}}], session=session)
    back = {"$multiply": ["$episode", -1]}
    await d.history.update_many({"movie_id": movie_id, "episode": {"$lt": 0}}, [{"$set": {
        "season": {"$toInt": {"$floor": {"$divide": [back, 10_000]}}}, "episode": {"$mod": [back, 10_000]}}}], session=session)
