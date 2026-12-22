from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select

from app.api.v1 import ai_config, auth, platform, resumes
from app.core.config import get_settings
from app.core.logging import configure_logging
from app.db.session import AsyncSessionLocal, init_db_schema
from app.models.entities import JobSource
from app.portals.adapters import PORTAL_ADAPTERS


async def _seed_job_sources() -> None:
    async with AsyncSessionLocal() as db:
        for adapter in PORTAL_ADAPTERS.values():
            existing = await db.scalar(select(JobSource).where(JobSource.slug == adapter.slug))
            if existing:
                continue
            db.add(
                JobSource(
                    slug=adapter.slug,
                    display_name=adapter.display_name,
                    integration_tier=adapter.integration_tier,
                    capabilities_json=adapter.capabilities.to_dict(),
                    limitations=adapter.limitations,
                    is_enabled=True,
                )
            )
        await db.commit()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    configure_logging()
    await init_db_schema()
    await _seed_job_sources()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version="1.0.0",
        description="BYOK Full-Stack AI Job Discovery & Application Platform (no local AI models).",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
    )

    @app.get("/health", tags=["system"])
    async def health() -> dict[str, str]:
        return {"status": "ok", "service": "autoapply-api"}

    app.include_router(auth.router, prefix=settings.api_v1_prefix)
    app.include_router(ai_config.router, prefix=settings.api_v1_prefix)
    app.include_router(resumes.router, prefix=settings.api_v1_prefix)
    app.include_router(platform.router, prefix=settings.api_v1_prefix)
    return app


app = create_app()
