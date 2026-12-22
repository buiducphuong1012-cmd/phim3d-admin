"""Danh sách người dùng của web phim: tìm, sửa tên/email, chặn. Không bao giờ trả về password_hash."""
import re
from typing import Literal

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field, field_validator
from pymongo.errors import DuplicateKeyError

from .db import db

router = APIRouter(prefix="/api/users")
EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")  # giống account.py của web
STATES = {"active": {"blocked": {"$ne": True}}, "blocked": {"blocked": True}}
SORTS = {"new": {"created_at": -1, "_id": -1}, "name": {"name": 1, "_id": 1}, "email": {"email": 1}}


@router.get("")
async def list_users(
    q: str = Query("", max_length=120),
    state: Literal["active", "blocked"] | None = None,
    sort: Literal["new", "name", "email"] = "new",
    page: int = Query(1, ge=1, le=100_000),
    limit: int = Query(20, ge=1, le=100),
):
    match: dict = dict(STATES[state]) if state else {}
    if q.strip():
        rx = {"$regex": re.escape(q.strip()), "$options": "i"}
        match["$or"] = [{"name": rx}, {"email": rx}]
    total = await db().users.count_documents(match)
    cur = await db().users.aggregate([
        {"$match": match}, {"$sort": SORTS[sort]}, {"$skip": (page - 1) * limit}, {"$limit": limit},
        {"$lookup": {"from": "history", "localField": "_id", "foreignField": "user_id", "as": "h", "pipeline": [
            {"$sort": {"updated_at": -1}}, {"$limit": 1}, {"$project": {"_id": 0, "updated_at": 1}}]}},
        {"$project": {"_id": 0, "id": {"$toString": "$_id"}, "name": 1, "email": 1, "created_at": 1,
                      "blocked": {"$eq": ["$blocked", True]}, "last_watch": {"$first": "$h.updated_at"}}},
    ])
    return {"items": await cur.to_list(), "total": total, "page": page, "limit": limit}


class UserEdit(BaseModel):
    """Chỉ những trường được gửi lên mới bị ghi. Ràng buộc giống lúc đăng ký trên web."""
    name: str = Field("", max_length=40)
    email: str = Field("", max_length=120)

    @field_validator("name")
    @classmethod
    def name_ok(cls, v):
        if not v.strip():
            raise ValueError("Tên không được để trống")
        return v.strip()

    @field_validator("email")
    @classmethod
    def email_ok(cls, v):
        v = v.strip().lower()
        if not EMAIL.match(v):
            raise ValueError("Email không hợp lệ")
        return v


async def _update(user_id: str, changes: dict):
    try:
        r = await db().users.update_one({"_id": ObjectId(user_id)}, {"$set": changes})
    except InvalidId:
        raise HTTPException(404, "Không tìm thấy người dùng")
    except DuplicateKeyError:
        raise HTTPException(409, "Email này đã có tài khoản khác dùng")
    if not r.matched_count:
        raise HTTPException(404, "Không tìm thấy người dùng")


@router.patch("/{user_id}")
async def edit_user(user_id: str, body: UserEdit):
    changes = body.model_dump(exclude_unset=True)
    if changes:
        await _update(user_id, changes)
    return {"ok": True}


class BlockedIn(BaseModel):
    blocked: bool


@router.put("/{user_id}/blocked")
async def set_blocked(user_id: str, body: BlockedIn):
    """Web phim kiểm tra `blocked` ở mỗi yêu cầu, nên chặn là các phiên đang đăng nhập cũng mất hiệu lực ngay."""
    await _update(user_id, {"blocked": body.blocked})
    return {"ok": True, "blocked": body.blocked}
