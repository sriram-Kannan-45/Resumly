from __future__ import annotations

import base64
import secrets
from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "AutoApply AI API"
    app_env: str = "development"
    api_v1_prefix: str = "/api/v1"

    database_url: str = "sqlite+aiosqlite:///./autoapply_dev.db"
    redis_url: str = "redis://localhost:6379/0"

    jwt_secret_key: str = Field(default_factory=lambda: secrets.token_urlsafe(48))
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 15
    refresh_token_expire_days: int = 14

    # 32-byte base64 KEK; override via environment / KMS in production!
    master_encryption_key: str = Field(
        default_factory=lambda: base64.b64encode(secrets.token_bytes(32)).decode("ascii")
    )
    kms_key_id: str = "local-env-kek-v1"

    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:8080"
    storage_dir: Path = Path("./storage")
    max_upload_bytes: int = 15 * 1024 * 1024
    allow_private_ai_endpoints: bool = False
    smtp_mode: str = "console"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    settings.storage_dir.mkdir(parents=True, exist_ok=True)
    return settings
