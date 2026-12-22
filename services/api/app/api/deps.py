from __future__ import annotations

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import decode_access_token
from app.db.session import get_db
from app.models.entities import AIProviderConfig, User

_bearer = HTTPBearer(auto_error=False)


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: AsyncSession = Depends(get_db),
) -> User:
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "AUTH_REQUIRED", "message": "Missing bearer access token."},
        )
    try:
        payload = decode_access_token(credentials.credentials)
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_TOKEN", "message": "Access token is invalid or expired."},
        )
    user_id = str(payload.get("sub", ""))
    user = await db.scalar(select(User).where(User.id == user_id, User.is_active.is_(True)))
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "USER_NOT_FOUND", "message": "User account not found or inactive."},
        )
    return user


async def require_validated_ai_config(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AIProviderConfig:
    """
    Mandatory AI Configuration Gate:
    Blocks AI-powered endpoints with HTTP 412 until the user configures and validates
    their own provider API key.
    """
    cfg = await db.scalar(
        select(AIProviderConfig).where(
            AIProviderConfig.user_id == user.id,
            AIProviderConfig.is_active.is_(True),
            AIProviderConfig.is_validated.is_(True),
        )
    )
    if not cfg:
        raise HTTPException(
            status_code=status.HTTP_412_PRECONDITION_FAILED,
            detail={
                "code": "AI_CONFIG_REQUIRED",
                "message": "Configure and validate an AI provider API key before using AI features.",
            },
        )
    return cfg
