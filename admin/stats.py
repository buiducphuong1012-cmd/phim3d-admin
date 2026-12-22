"""Số liệu cho dashboard.

- Tổng lượt xem: trường `views` của phim, web cộng 1 mỗi lần trang xem phim được mở.
- Lượt xem theo ngày: collection `view_stats`, chỉ có từ ngày web bắt đầu ghi. Ngày trước đó trả về null, không phải 0.
Phim mẫu (seed.py của web) có `views` đặt sẵn, không phải lượt xem thật, nên không tính vào đây.
"""
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter

from .db import db
from .movies import ROW, STATES

router = APIRouter(prefix="/api")
VN = timezone(timedelta(hours=7))  # phải trùng múi giờ web dùng khi ghi view_stats
DAYS = 30
TOP = 8
REAL = {"source.name": {"$ne": "sample"}}


@router.get("/dashboard")
async def dashboard():
    d, now = db(), datetime.now(VN)
    dates = [(now - timedelta(days=i)).strftime("%Y-%m-%d") for i in range(DAYS - 1, -1, -1)]
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)

    counts = {"total": await d.movies.count_documents({}),
              "sample": await d.movies.count_documents({"source.name": "sample"})}
    for k, match in STATES.items():
        counts[k] = await d.movies.count_documents(match)
    for k, n in (("new_7d", 7), ("new_30d", 30)):
        counts[k] = await d.movies.count_documents({**REAL, "created_at": {"$gte": midnight - timedelta(days=n - 1)}})

    cur = await d.movies.aggregate([{"$match": REAL}, {"$group": {"_id": None, "n": {"$sum": "$views"}}}])
    total = await cur.to_list()

    not_sample = {"movie_id": {"$nin": await d.movies.distinct("id", {"source.name": "sample"})}}
    first = await d.view_stats.find_one({}, sort=[("date", 1)])
    since = first["date"] if first else None
    in_range = {**not_sample, "date": {"$gte": dates[0], "$lte": dates[-1]}}
    cur = await d.view_stats.aggregate([{"$match": in_range}, {"$group": {"_id": "$date", "n": {"$sum": "$views"}}}])
    by_day = {r["_id"]: r["n"] for r in await cur.to_list()}
    days = [{"date": x, "views": by_day.get(x, 0) if since and x >= since else None} for x in dates]

    cur = await d.view_stats.aggregate([
        {"$match": in_range}, {"$group": {"_id": "$movie_id", "n": {"$sum": "$views"}}},
        {"$sort": {"n": -1, "_id": -1}}, {"$limit": TOP}])
    recent = {r["_id"]: r["n"] for r in await cur.to_list()}
    rows = {m["id"]: m for m in await _rows({"id": {"$in": list(recent)}}, {"id": 1})}

    return {
        "views": {"total": total[0]["n"] if total else 0, "since": since, "days": days,
                  "today": days[-1]["views"], "last_7d": sum(x["views"] or 0 for x in days[-7:]) if since else None},
        "movies": counts,
        "newest": await _rows(REAL, {"created_at": -1, "id": -1}),
        "top_total": await _rows({**REAL, "views": {"$gt": 0}}, {"views": -1, "id": -1}),
        "top_30d": [{**rows[i], "views": n} for i, n in recent.items() if i in rows],
    }


async def _rows(match: dict, sort: dict) -> list[dict]:
    cur = await db().movies.aggregate([{"$match": match}, {"$sort": sort}, {"$limit": TOP}, {"$project": ROW}])
    return await cur.to_list()
