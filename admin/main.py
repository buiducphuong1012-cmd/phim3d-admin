"""Trang admin Phim3D: dashboard, quản lý phim và người dùng.

    uvicorn admin.main:app --port 3002      (chạy từ thư mục gốc repo)
"""
import asyncio
import logging
import secrets
import time
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.security import HTTPBasic, HTTPBasicCredentials
from fastapi.staticfiles import StaticFiles
from pymongo.errors import PyMongoError

from . import db, episodes, movies, stats, users
from .config import settings

log = logging.getLogger("uvicorn.error")
HERE = Path(__file__).resolve().parent
# Mỗi trang một file HTML trong pages/. Thêm trang thì thêm ở đây và trong MENU của static/app.js.
PAGES = {"/": "index.html", "/phim": "phim.html", "/phim/{movie_id:int}": "tap-phim.html", "/nguoi-dung": "nguoi-dung.html"}
REALM = "Phim3D Admin"


@asynccontextmanager
async def lifespan(app: FastAPI):
    yield
    await db.close()


app = FastAPI(title=REALM, lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
basic = HTTPBasic(realm=REALM)


# Chống dò mật khẩu: sai quá nhiều trong 10 phút thì chặn tạm, kể cả khi sau đó nhập đúng.
# ALL_LIMIT tính chung mọi IP, phòng khi kẻ dò đổi IP liên tục. Bộ đếm nằm trong RAM, khởi động lại là về 0.
WINDOW, IP_LIMIT, ALL_LIMIT = 600, 10, 200
_fails: list[tuple[float, str]] = []


def _client_ip(request: Request) -> str:
    # Trên Render, request đi qua Cloudflare và IP thật nằm ở header này. X-Forwarded-For thì người gọi tự đặt được.
    return request.headers.get("cf-connecting-ip") or (request.client.host if request.client else "")


async def auth(request: Request, cred: HTTPBasicCredentials = Depends(basic)):
    if not settings.admin_password:
        raise HTTPException(503, "Chưa đặt ADMIN_PASSWORD")
    ip, now = _client_ip(request), time.monotonic()
    _fails[:] = [f for f in _fails if now - f[0] < WINDOW]
    if len(_fails) >= ALL_LIMIT or sum(f[1] == ip for f in _fails) >= IP_LIMIT:
        raise HTTPException(429, "Nhập sai mật khẩu quá nhiều lần, thử lại sau 10 phút")
    ok = secrets.compare_digest(cred.username.encode(), settings.admin_user.encode()) & \
        secrets.compare_digest(cred.password.encode(), settings.admin_password.encode())
    if not ok:
        _fails.append((now, ip))
        await asyncio.sleep(1)  # làm chậm việc dò mật khẩu
        raise HTTPException(401, "Sai tài khoản hoặc mật khẩu", headers={"WWW-Authenticate": f'Basic realm="{REALM}"'})


@app.middleware("http")
async def protect(request: Request, call_next):
    # Trình duyệt tự gửi kèm đăng nhập Basic, nên phải chặn trang web khác gọi lệnh sửa/xoá thay mình
    origin, site = request.headers.get("origin"), request.headers.get("sec-fetch-site")
    foreign = site not in ("same-origin", "none") if site else \
        bool(origin) and urlsplit(origin).netloc != request.headers.get("host")
    if request.method not in ("GET", "HEAD") and foreign:
        return JSONResponse({"detail": "Yêu cầu đến từ trang khác, đã chặn"}, status_code=403)
    resp = await call_next(request)
    resp.headers["X-Robots-Tag"] = "noindex, nofollow"
    resp.headers["X-Frame-Options"] = "DENY"
    resp.headers["Cache-Control"] = "no-cache" if request.url.path.startswith("/static/") else "no-store"
    return resp


@app.exception_handler(PyMongoError)
async def db_error(request: Request, e: PyMongoError):
    log.error("MongoDB lỗi ở %s: %s", request.url.path, e)
    return JSONResponse({"detail": "Không đọc/ghi được MongoDB. Kiểm tra MONGODB_URI và xem log của admin."}, status_code=503)


@app.get("/health")
async def health():
    # Không kiểm tra MongoDB: khi MongoDB lỗi, trang vẫn phải mở được để báo lỗi, khởi động lại admin không giúp gì
    return {"ok": True}


private = APIRouter(dependencies=[Depends(auth)])


def _page(name: str):
    async def serve():
        return FileResponse(HERE / "pages" / name)
    return serve


for _path, _name in PAGES.items():
    private.add_api_route(_path, _page(_name), methods=["GET"])


@private.get("/api/config")
async def config():
    return {"web_url": settings.web_url.rstrip("/")}


private.include_router(stats.router)
private.include_router(movies.router)
private.include_router(episodes.router)
private.include_router(users.router)
app.include_router(private)
app.mount("/static", StaticFiles(directory=HERE / "static"), name="static")  # chỉ có CSS/JS, không có dữ liệu
