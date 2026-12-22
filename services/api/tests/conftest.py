from __future__ import annotations

import base64
import os
import tempfile
from pathlib import Path

_tmp = tempfile.mkdtemp(prefix="autoapply_test_")
os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{Path(_tmp) / 'test.db'}"
os.environ["STORAGE_DIR"] = str(Path(_tmp) / "storage")
os.environ["JWT_SECRET_KEY"] = "test-jwt-secret-key-at-least-32-bytes-long!"
os.environ["MASTER_ENCRYPTION_KEY"] = base64.b64encode(b"0" * 32).decode("ascii")
os.environ["APP_ENV"] = "development"
os.environ["SMTP_MODE"] = "console"

import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from app.main import app, _seed_job_sources
from app.db.session import init_db_schema


@pytest_asyncio.fixture(scope="session", autouse=True)
async def _setup_db():
    await init_db_schema()
    await _seed_job_sources()
    yield


@pytest_asyncio.fixture
async def client():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as ac:
        yield ac
