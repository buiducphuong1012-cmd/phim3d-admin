from pymongo import AsyncMongoClient

from .config import settings

_client: AsyncMongoClient | None = None


def db():
    """Kết nối khi dùng lần đầu, nên trang vẫn mở được để báo lỗi khi MongoDB chưa chạy."""
    global _client
    if _client is None:
        _client = AsyncMongoClient(settings.mongodb_uri, serverSelectionTimeoutMS=8000, tz_aware=True)
    return _client[settings.mongodb_db]


async def transaction(work):
    """Chạy work(session): ghi nhiều nơi thì được hết hoặc không gì cả. MongoDB Atlas (replica set) có transaction;
    MongoDB chạy một máy lẻ thì không, khi đó chạy thường với session = None."""
    client = db().client
    hello = await client.admin.command("hello")
    if "setName" not in hello and hello.get("msg") != "isdbgrid":
        return await work(None)
    async with client.start_session() as session:
        return await session.with_transaction(work)


async def close():
    global _client
    if _client is not None:
        await _client.close()
        _client = None
