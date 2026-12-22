"""Cấu hình trang admin. Đọc file .env ở thư mục gốc repo (biến môi trường của hệ thống được ưu tiên hơn)."""
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", env_file_encoding="utf-8", extra="ignore")

    mongodb_uri: str
    mongodb_db: str = "film3d"
    port: int = 3002

    # Đăng nhập trang admin. Để trống mật khẩu thì trang không cho vào.
    admin_user: str = "admin"
    admin_password: str = ""

    # Địa chỉ web phim, chỉ dùng để tạo link "Xem trên web"
    web_url: str = "http://localhost:3000"


settings = Settings()
