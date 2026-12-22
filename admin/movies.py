"""Danh sách phim: tìm, sửa thông tin, tạm ẩn, xoá."""
import re
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field, field_validator

from .db import db
from .text import no_accent, search_text

router = APIRouter(prefix="/api/movies")

MovieType = Literal["bo", "le", "3d", "hh"]
NOT_HIDDEN = {"hidden": {"$ne": True}}
SHOWN_EPISODE = {"$elemMatch": {"episodes": {"$elemMatch": NOT_HIDDEN}}}  # có ít nhất 1 tập không bị ẩn, giống web
STATES = {
    "visible": {**NOT_HIDDEN, "seasons": SHOWN_EPISODE},           # đang hiện trên web
    "hidden": {"hidden": True},                                    # admin tạm ẩn
    "empty": {**NOT_HIDDEN, "seasons": {"$not": SHOWN_EPISODE}},   # chưa có tập, hoặc mọi tập đều tạm ẩn: web không hiện
}
SORTS = {
    "new": {"created_at": -1, "id": -1},
    "updated": {"updated_at": -1, "id": -1},
    "views": {"views": -1, "id": -1},
    "title": {"search_text": 1, "id": 1},
}
_EPISODES = {"$reduce": {"input": {"$ifNull": ["$seasons.episodes", []]}, "initialValue": [],
                         "in": {"$concatArrays": ["$$value", {"$ifNull": ["$$this", []]}]}}}
ROW = {
    "_id": 0, "id": 1, "slug": 1, "title": 1, "origin_title": 1, "type": 1, "year": 1, "poster_url": 1,
    "views": {"$ifNull": ["$views", 0]}, "created_at": 1, "updated_at": 1,
    "hidden": {"$eq": ["$hidden", True]}, "sample": {"$eq": ["$source.name", "sample"]},
    "episodes": {"$size": _EPISODES},
    "episodes_hidden": {"$size": {"$filter": {"input": _EPISODES, "as": "e", "cond": {"$eq": ["$$e.hidden", True]}}}},
}
RUNNING = ["downloading", "uploading"]  # job crawler đang xử lý
WAITING = ["queued", "paused"]


@router.get("")
async def list_movies(
    q: str = Query("", max_length=100),
    type: MovieType | None = None,
    state: Literal["visible", "hidden", "empty"] | None = None,
    sort: Literal["new", "updated", "views", "title"] = "new",
    page: int = Query(1, ge=1, le=100_000),
    limit: int = Query(20, ge=1, le=100),
):
    match: dict = dict(STATES[state]) if state else {}
    if type:
        match["type"] = type
    if q.strip():
        match["search_text"] = {"$regex": re.escape(no_accent(q))}
    total = await db().movies.count_documents(match)
    cur = await db().movies.aggregate([
        {"$match": match}, {"$sort": SORTS[sort]}, {"$skip": (page - 1) * limit}, {"$limit": limit}, {"$project": ROW},
    ])
    return {"items": await cur.to_list(), "total": total, "page": page, "limit": limit}


async def _get(movie_id: int) -> dict:
    m = await db().movies.find_one({"id": movie_id}, {"_id": 0})
    if not m:
        raise HTTPException(404, "Không tìm thấy phim (có thể đã bị xoá)")
    return m


def _hf_paths(m: dict) -> list[str]:
    return [e["hf_path"] for s in m.get("seasons") or [] for e in s.get("episodes") or [] if e.get("hf_path")]


EDITABLE = ("title", "origin_title", "type", "year", "genres", "quality", "rating", "description",
            "poster_url", "banner_url", "status", "schedule_days")


@router.get("/{movie_id}")
async def get_movie(movie_id: int):
    m = await _get(movie_id)
    return {"id": m["id"], "slug": m["slug"], "hidden": m.get("hidden") is True, **{k: m.get(k) for k in EDITABLE}}


class MovieEdit(BaseModel):
    """Chỉ những trường được gửi lên mới bị ghi, trường khác giữ nguyên."""
    title: str = Field("", min_length=1, max_length=200)
    origin_title: str = Field("", max_length=200)
    type: MovieType = "bo"
    year: int = Field(2000, ge=1900, le=2100)
    genres: list[str] = Field(default_factory=list, max_length=20)
    quality: str = Field("HD", min_length=1, max_length=20)
    rating: float = Field(0, ge=0, le=10, allow_inf_nan=False)
    description: str = Field("", max_length=3000)
    poster_url: str = Field("", max_length=1000)
    banner_url: str = Field("", max_length=1000)
    status: Literal["ongoing", "completed"] = "ongoing"
    schedule_days: list[int] = Field(default_factory=list, max_length=7)

    @field_validator("title")
    @classmethod
    def title_ok(cls, v):
        if not v.strip():
            raise ValueError("Tên phim không được để trống")
        return v.strip()

    @field_validator("origin_title", "description", "quality")
    @classmethod
    def strip(cls, v):
        return v.strip()

    @field_validator("genres")
    @classmethod
    def genres_ok(cls, v):
        return list(dict.fromkeys(g.strip() for g in v if g.strip()))

    @field_validator("poster_url", "banner_url")
    @classmethod
    def url_ok(cls, v):
        v = v.strip()
        if v and not v.startswith(("http://", "https://", "/")):
            raise ValueError("Link ảnh phải bắt đầu bằng http:// hoặc https://")
        return v

    @field_validator("schedule_days")
    @classmethod
    def days_ok(cls, v):
        if any(d < 0 or d > 6 for d in v):
            raise ValueError("Lịch chiếu phải trong 0..6")
        return sorted(set(v))


@router.patch("/{movie_id}")
async def edit_movie(movie_id: int, body: MovieEdit):
    # Không đổi updated_at: web dùng nó để xếp "phim mới", crawler dùng nó để ghi tập có điều kiện.
    # Không đổi slug: slug nằm trong link trang phim, thông báo và đường dẫn file trên Hugging Face.
    m, changes = await _get(movie_id), body.model_dump(exclude_unset=True)
    if not changes:
        return {"ok": True}
    changes["search_text"] = search_text({**m, **changes})
    r = await db().movies.update_one({"id": movie_id}, {"$set": changes})
    if not r.matched_count:
        raise HTTPException(404, "Không tìm thấy phim (có thể đã bị xoá)")
    return {"ok": True}


class HiddenIn(BaseModel):
    hidden: bool


@router.put("/{movie_id}/hidden")
async def set_hidden(movie_id: int, body: HiddenIn):
    r = await db().movies.update_one({"id": movie_id}, {"$set": {"hidden": body.hidden}})
    if not r.matched_count:
        raise HTTPException(404, "Không tìm thấy phim (có thể đã bị xoá)")
    return {"ok": True, "hidden": body.hidden}


@router.get("/{movie_id}/related")
async def related(movie_id: int):
    """Những gì sẽ mất khi xoá phim, để hiện trong hộp xác nhận."""
    m, d = await _get(movie_id), db()
    by = {"movie_id": movie_id}
    paths = _hf_paths(m)
    return {
        "title": m["title"],
        "episodes": sum(len(s.get("episodes") or []) for s in m.get("seasons") or []),
        "comments": await d.comments.count_documents(by),
        "history": await d.history.count_documents(by),
        "reports": await d.reports.count_documents(by),
        "users": await d.users.count_documents({"$or": [{k: movie_id} for k in ("saved", "liked", "follows")]}),
        "jobs_running": await d.jobs.count_documents({**by, "status": {"$in": RUNNING}}),
        "jobs_waiting": await d.jobs.count_documents({**by, "status": {"$in": WAITING}}),
        "hf_files": len(paths),
        "hf_folders": sorted({"/".join(p.split("/")[:2]) for p in paths}),
    }


@router.delete("/{movie_id}")
async def delete_movie(movie_id: int):
    """Xoá phim và dữ liệu liên quan. Bản ghi phim bị xoá sau cùng, nên nếu đứt giữa chừng thì bấm xoá lại là được.

    Video trên Hugging Face giữ nguyên; danh sách file được ghi vào `deleted_movies` để sau này còn biết mà dọn.
    """
    m, d, now = await _get(movie_id), db(), datetime.now(timezone.utc)
    by = {"movie_id": movie_id}
    # Huỷ job đang chờ trước, rồi mới xem còn job nào đang chạy không: job chờ không kịp chuyển sang chạy ở giữa.
    if await d.jobs.count_documents({**by, "status": {"$in": RUNNING}}):
        raise HTTPException(409, "Crawler đang tải hoặc upload tập của phim này. Chờ xong (hoặc tạm dừng job ở crawler) rồi xoá.")
    await d.jobs.update_many({**by, "status": {"$in": WAITING}},
                             {"$set": {"status": "cancelled", "phase": "Đã huỷ (phim bị xoá)", "updated_at": now}})
    if await d.jobs.count_documents({**by, "status": {"$in": RUNNING}}):
        raise HTTPException(409, "Crawler vừa bắt đầu tải một tập của phim này. Chờ xong rồi xoá.")
    await d.movies.update_one({"id": movie_id}, {"$set": {"hidden": True}})  # web ngừng ghi thêm trong lúc dọn
    for name in ("comments", "history", "notifications", "reports", "view_stats"):
        await d[name].delete_many(by)
    lists = {k: movie_id for k in ("saved", "liked", "follows")}
    await d.users.update_many({"$or": [{k: v} for k, v in lists.items()]}, {"$pull": lists})
    m = await _get(movie_id)  # đọc lại: có thể vừa có tập mới
    await d.deleted_movies.update_one({"id": movie_id}, {"$set": {
        "title": m["title"], "slug": m["slug"], "hf_paths": _hf_paths(m), "deleted_at": now}}, upsert=True)
    await d.movies.delete_one({"id": movie_id})
    return {"ok": True}
