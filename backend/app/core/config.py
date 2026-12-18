from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


BASE_DIR = Path(__file__).resolve().parent.parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "CrimeNexus"
    APP_ENV: str = "development"
    DEBUG: bool = True
    API_V1_PREFIX: str = "/api/v1"

    # Defaults to local SQLite file if DATABASE_URL env var is not provided,
    # while .env.example and docker-compose.yml configure PostgreSQL.
    DATABASE_URL: str = f"sqlite:///{(BASE_DIR / 'crimenexus_dev.db').as_posix()}"

    JWT_SECRET_KEY: str = "crimenexus-dev-only-secret-change-in-production-9f8e7d6c5b4a"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 240
    REMEMBER_ME_EXPIRE_MINUTES: int = 10080  # 7 days
    COOKIE_NAME: str = "crimenexus_access_token"
    COOKIE_SECURE: bool = False
    COOKIE_SAMESITE: str = "lax"

    FRONTEND_URL: str = "http://localhost:3000"
    CORS_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000"

    UPLOAD_DIR: str = str(BASE_DIR / "storage" / "uploads")
    REPORT_DIR: str = str(BASE_DIR / "storage" / "reports")
    BACKUP_DIR: str = str(BASE_DIR / "storage" / "backups")
    MAX_UPLOAD_SIZE_MB: int = 15

    LOGIN_RATE_LIMIT_MAX_ATTEMPTS: int = 8
    LOGIN_RATE_LIMIT_WINDOW_SECONDS: int = 60

    AUTO_SEED_DEMO_DATA: bool = True

    @property
    def cors_origins_list(self) -> List[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]

    @property
    def max_upload_size_bytes(self) -> int:
        return self.MAX_UPLOAD_SIZE_MB * 1024 * 1024

    def ensure_storage_dirs(self) -> None:
        Path(self.UPLOAD_DIR).mkdir(parents=True, exist_ok=True)
        Path(self.REPORT_DIR).mkdir(parents=True, exist_ok=True)
        Path(self.BACKUP_DIR).mkdir(parents=True, exist_ok=True)


@lru_cache()
def get_settings() -> Settings:
    settings = Settings()
    settings.ensure_storage_dirs()
    return settings
