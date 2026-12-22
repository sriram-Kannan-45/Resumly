"""initial schema (22 tables + auth_tokens)

Revision ID: 0001_initial
Revises:
Create Date: 2026-12-22
"""
from __future__ import annotations

from alembic import op
from app.db.base import Base
from app.models import entities  # noqa: F401

revision = "0001_initial"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    Base.metadata.create_all(bind=bind)


def downgrade() -> None:
    bind = op.get_bind()
    Base.metadata.drop_all(bind=bind)
