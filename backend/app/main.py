from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import inspect, text

from app.api.routes import admin, analyst, auth, investigations, notifications, reports
from app.core.config import get_settings
from app.core.database import Base, SessionLocal, engine
import app.models  # noqa: F401
from app.services.seed import seed_demo_data


def _ensure_schema_columns() -> None:
    """Safely add newly introduced columns on pre-existing dev databases."""
    inspector = inspect(engine)
    if "crime_reports" in inspector.get_table_names():
        cols = {c["name"] for c in inspector.get_columns("crime_reports")}
        if "is_anonymous" not in cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE crime_reports ADD COLUMN is_anonymous BOOLEAN NOT NULL DEFAULT FALSE"))


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    settings.ensure_storage_dirs()
    Base.metadata.create_all(bind=engine)
    _ensure_schema_columns()
    if settings.AUTO_SEED_DEMO_DATA:
        db = SessionLocal()
        try:
            seed_demo_data(db)
        finally:
            db.close()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="CrimeNexus API",
        description="AI-Powered Criminal Network Analysis System — Academic Investigation Intelligence Platform",
        version="1.0.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    prefix = settings.API_V1_PREFIX
    app.include_router(auth.router, prefix=prefix)
    app.include_router(notifications.router, prefix=prefix)
    app.include_router(reports.router, prefix=prefix)
    app.include_router(investigations.router, prefix=prefix)
    app.include_router(analyst.router, prefix=prefix)
    app.include_router(admin.router, prefix=prefix)

    @app.get("/health", tags=["Health"])
    def health_check():
        return {"status": "ok", "service": "crimenexus-backend", "version": "1.0.0"}

    return app


app = create_app()
