from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.core.security import (
    create_access_token,
    generate_opaque_token,
    hash_password,
    hash_token,
    verify_password,
)
from app.db.session import get_db
from app.models.entities import AuditLog, AuthToken, User, UserProfile, UserSession
from app.schemas.dto import (
    ForgotPasswordRequest,
    LoginRequest,
    RefreshRequest,
    RegisterRequest,
    ResetPasswordRequest,
    TokenResponse,
    UserOut,
    VerifyEmailRequest,
)

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
async def register(body: RegisterRequest, db: AsyncSession = Depends(get_db)) -> TokenResponse:
    email_norm = body.email.lower().strip()
    existing = await db.scalar(select(User).where(User.email == email_norm))
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "EMAIL_EXISTS", "message": "An account with this email already exists."},
        )

    user = User(email=email_norm, password_hash=hash_password(body.password), role="user")
    db.add(user)
    await db.flush()
    db.add(UserProfile(user_id=user.id, full_name=body.full_name.strip()))

    # Single-use email verification token
    raw_verify = generate_opaque_token(24)
    db.add(
        AuthToken(
            user_id=user.id,
            purpose="verify_email",
            token_hash=hash_token(raw_verify),
            expires_at=datetime.now(timezone.utc) + timedelta(hours=24),
        )
    )

    raw_refresh = generate_opaque_token(32)
    settings = get_settings()
    db.add(
        UserSession(
            user_id=user.id,
            refresh_token_hash=hash_token(raw_refresh),
            device_label="Initial Registration",
            expires_at=datetime.now(timezone.utc) + timedelta(days=settings.refresh_token_expire_days),
        )
    )
    db.add(AuditLog(user_id=user.id, event_type="auth.register", resource_type="user", resource_id=user.id))
    await db.commit()

    access, exp = create_access_token(user.id, user.role)
    return TokenResponse(
        access_token=access,
        refresh_token=raw_refresh,
        expires_in=exp,
        verification_token_dev=raw_verify if settings.app_env == "development" and settings.smtp_mode == "console" else None,
    )


@router.post("/login", response_model=TokenResponse)
async def login(body: LoginRequest, db: AsyncSession = Depends(get_db)) -> TokenResponse:
    email_norm = body.email.lower().strip()
    user = await db.scalar(select(User).where(User.email == email_norm, User.is_active.is_(True)))
    if not user or not verify_password(user.password_hash, body.password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_CREDENTIALS", "message": "Invalid email or password."},
        )

    settings = get_settings()
    raw_refresh = generate_opaque_token(32)
    db.add(
        UserSession(
            user_id=user.id,
            refresh_token_hash=hash_token(raw_refresh),
            device_label=body.device_label[:120],
            expires_at=datetime.now(timezone.utc) + timedelta(days=settings.refresh_token_expire_days),
        )
    )
    db.add(AuditLog(user_id=user.id, event_type="auth.login", resource_type="user", resource_id=user.id))
    await db.commit()

    access, exp = create_access_token(user.id, user.role)
    return TokenResponse(access_token=access, refresh_token=raw_refresh, expires_in=exp)


@router.post("/refresh", response_model=TokenResponse)
async def refresh(body: RefreshRequest, db: AsyncSession = Depends(get_db)) -> TokenResponse:
    tok_hash = hash_token(body.refresh_token)
    sess = await db.scalar(select(UserSession).where(UserSession.refresh_token_hash == tok_hash))
    now = datetime.now(timezone.utc)
    if not sess or sess.revoked_at is not None or sess.expires_at.replace(tzinfo=timezone.utc) < now:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_REFRESH", "message": "Refresh token is invalid, expired, or revoked."},
        )
    user = await db.scalar(select(User).where(User.id == sess.user_id, User.is_active.is_(True)))
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail={"code": "USER_NOT_FOUND", "message": "Account inactive."})

    # Rotate refresh token
    sess.revoked_at = now
    settings = get_settings()
    new_refresh = generate_opaque_token(32)
    db.add(
        UserSession(
            user_id=user.id,
            refresh_token_hash=hash_token(new_refresh),
            device_label=sess.device_label,
            expires_at=now + timedelta(days=settings.refresh_token_expire_days),
        )
    )
    await db.commit()

    access, exp = create_access_token(user.id, user.role)
    return TokenResponse(access_token=access, refresh_token=new_refresh, expires_in=exp)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(body: RefreshRequest, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> None:
    tok_hash = hash_token(body.refresh_token)
    sess = await db.scalar(select(UserSession).where(UserSession.refresh_token_hash == tok_hash, UserSession.user_id == user.id))
    if sess and sess.revoked_at is None:
        sess.revoked_at = datetime.now(timezone.utc)
        await db.commit()


@router.post("/verify-email")
async def verify_email(body: VerifyEmailRequest, db: AsyncSession = Depends(get_db)) -> dict[str, str]:
    tok = await db.scalar(
        select(AuthToken).where(
            AuthToken.token_hash == hash_token(body.token),
            AuthToken.purpose == "verify_email",
            AuthToken.used_at.is_(None),
        )
    )
    now = datetime.now(timezone.utc)
    if not tok or tok.expires_at.replace(tzinfo=timezone.utc) < now:
        raise HTTPException(status_code=400, detail={"code": "INVALID_TOKEN", "message": "Verification token invalid or expired."})
    user = await db.scalar(select(User).where(User.id == tok.user_id))
    if user:
        user.email_verified_at = now
    tok.used_at = now
    await db.commit()
    return {"status": "verified"}


@router.post("/forgot-password")
async def forgot_password(body: ForgotPasswordRequest, db: AsyncSession = Depends(get_db)) -> dict[str, str | None]:
    # Always return uniform message to prevent email enumeration.
    user = await db.scalar(select(User).where(User.email == body.email.lower().strip()))
    dev_tok: str | None = None
    settings = get_settings()
    if user:
        raw = generate_opaque_token(24)
        db.add(
            AuthToken(
                user_id=user.id,
                purpose="reset_password",
                token_hash=hash_token(raw),
                expires_at=datetime.now(timezone.utc) + timedelta(minutes=30),
            )
        )
        await db.commit()
        if settings.app_env == "development" and settings.smtp_mode == "console":
            dev_tok = raw
    return {"status": "if_account_exists_reset_sent", "reset_token_dev": dev_tok}


@router.post("/reset-password")
async def reset_password(body: ResetPasswordRequest, db: AsyncSession = Depends(get_db)) -> dict[str, str]:
    tok = await db.scalar(
        select(AuthToken).where(
            AuthToken.token_hash == hash_token(body.token),
            AuthToken.purpose == "reset_password",
            AuthToken.used_at.is_(None),
        )
    )
    now = datetime.now(timezone.utc)
    if not tok or tok.expires_at.replace(tzinfo=timezone.utc) < now:
        raise HTTPException(status_code=400, detail={"code": "INVALID_TOKEN", "message": "Reset token invalid or expired."})
    user = await db.scalar(select(User).where(User.id == tok.user_id))
    if not user:
        raise HTTPException(status_code=404, detail={"code": "USER_NOT_FOUND", "message": "User not found."})
    user.password_hash = hash_password(body.new_password)
    tok.used_at = now
    # Revoke all existing sessions on password reset
    sessions = (await db.scalars(select(UserSession).where(UserSession.user_id == user.id, UserSession.revoked_at.is_(None)))).all()
    for s in sessions:
        s.revoked_at = now
    await db.commit()
    return {"status": "password_reset"}


@router.get("/me", response_model=UserOut)
async def me(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> UserOut:
    prof = await db.scalar(select(UserProfile).where(UserProfile.user_id == user.id))
    return UserOut(
        id=user.id,
        email=user.email,
        full_name=prof.full_name if prof else "",
        role=user.role,
        email_verified=user.email_verified_at is not None,
    )
