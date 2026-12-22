from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.adapters.base import AIProviderError
from app.ai.adapters.providers import build_adapter, list_provider_catalog
from app.api.deps import get_current_user
from app.core.crypto import decrypt_secret, encrypt_secret
from app.db.session import get_db
from app.models.entities import AIProviderConfig, AuditLog, User
from app.schemas.dto import (
    AIConfigOut,
    AIConfigSaveRequest,
    AIValidateRequest,
    AIValidateResponse,
    ProviderInfo,
)

router = APIRouter(prefix="/ai", tags=["ai-config"])


def _to_out(cfg: AIProviderConfig) -> AIConfigOut:
    # NEVER returns encrypted_api_key, encrypted_dek, or plaintext key!
    return AIConfigOut(
        id=cfg.id,
        provider=cfg.provider,
        model_id=cfg.model_id,
        base_url_override=cfg.base_url_override,
        key_fingerprint=cfg.key_fingerprint,
        is_validated=cfg.is_validated,
        validated_at=cfg.validated_at,
        capabilities=cfg.capabilities_json or {},
        is_active=cfg.is_active,
    )


def _aad(user_id: str, provider: str, cfg_id: str) -> str:
    return f"user:{user_id}:provider:{provider}:cfg:{cfg_id}"


@router.get("/providers", response_model=list[ProviderInfo])
async def get_providers() -> list[ProviderInfo]:
    return [ProviderInfo(**p) for p in list_provider_catalog()]


@router.get("/models")
async def get_models(
    provider: str = Query(...),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """
    Returns ONLY models confirmed live through the selected provider using the user's
    saved encrypted key. Never returns hardcoded unverified model lists.
    """
    cfg = await db.scalar(
        select(AIProviderConfig).where(
            AIProviderConfig.user_id == user.id,
            AIProviderConfig.provider == provider,
            AIProviderConfig.is_active.is_(True),
        )
    )
    if not cfg:
        raise HTTPException(
            status_code=status.HTTP_412_PRECONDITION_FAILED,
            detail={"code": "AI_CONFIG_REQUIRED", "message": f"Save an API key for '{provider}' first to query live available models."},
        )
    key = decrypt_secret(cfg.encrypted_api_key, cfg.encrypted_dek, aad=_aad(user.id, cfg.provider, cfg.id), kms_key_id=cfg.kms_key_id)
    try:
        adapter = build_adapter(cfg.provider, api_key=key, model_id=cfg.model_id, base_url_override=cfg.base_url_override)
        models = await adapter.list_models()
    except AIProviderError as exc:
        raise HTTPException(status_code=exc.status_code or 502, detail={"code": exc.code, "message": str(exc)})
    return {"provider": provider, "models": models}


@router.post("/config", response_model=AIConfigOut, status_code=status.HTTP_200_OK)
async def save_ai_config(
    body: AIConfigSaveRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AIConfigOut:
    # Deactivate prior configs for user so exactly one active config applies
    priors = (await db.scalars(select(AIProviderConfig).where(AIProviderConfig.user_id == user.id, AIProviderConfig.is_active.is_(True)))).all()
    for p in priors:
        p.is_active = False

    cfg_id = str(uuid.uuid4())
    env_ct = encrypt_secret(body.api_key.strip(), aad=_aad(user.id, body.provider, cfg_id))
    cfg = AIProviderConfig(
        id=cfg_id,
        user_id=user.id,
        provider=body.provider,
        model_id=body.model_id.strip(),
        base_url_override=body.base_url_override.strip() if body.base_url_override else None,
        encrypted_api_key=env_ct.encrypted_value,
        encrypted_dek=env_ct.encrypted_dek,
        kms_key_id=env_ct.kms_key_id,
        key_fingerprint=env_ct.fingerprint,
        is_validated=False,  # MUST be confirmed via /validate!
        is_active=True,
    )
    db.add(cfg)
    db.add(AuditLog(user_id=user.id, event_type="ai.config.saved", resource_type="ai_provider_config", resource_id=cfg.id, metadata_json={"provider": body.provider}))
    await db.commit()
    return _to_out(cfg)


@router.post("/validate", response_model=AIValidateResponse)
async def validate_ai_config(
    body: AIValidateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AIValidateResponse:
    cfg = await db.scalar(
        select(AIProviderConfig).where(AIProviderConfig.user_id == user.id, AIProviderConfig.is_active.is_(True))
    )

    if body.api_key and body.provider and body.model_id:
        provider = body.provider
        model_id = body.model_id.strip()
        api_key = body.api_key.strip()
        base_url = body.base_url_override
    elif cfg:
        provider = body.provider or cfg.provider
        model_id = body.model_id or cfg.model_id
        base_url = body.base_url_override or cfg.base_url_override
        api_key = decrypt_secret(cfg.encrypted_api_key, cfg.encrypted_dek, aad=_aad(user.id, cfg.provider, cfg.id), kms_key_id=cfg.kms_key_id)
    else:
        raise HTTPException(status_code=412, detail={"code": "AI_CONFIG_REQUIRED", "message": "No AI configuration found to validate."})

    try:
        adapter = build_adapter(provider, api_key=api_key, model_id=model_id, base_url_override=base_url)
        valid, models, caps = await adapter.validate_connection()
    except (AIProviderError, ValueError) as exc:
        if cfg and not body.api_key:
            cfg.is_validated = False
            await db.commit()
        code = getattr(exc, "code", "INVALID_CONFIGURATION")
        status_code = getattr(exc, "status_code", None) or 400
        raise HTTPException(status_code=status_code, detail={"code": code, "message": str(exc)})

    if cfg and (not body.api_key or (provider == cfg.provider and model_id == cfg.model_id)):
        cfg.is_validated = valid
        cfg.validated_at = datetime.now(timezone.utc) if valid else None
        cfg.capabilities_json = caps
        db.add(AuditLog(user_id=user.id, event_type="ai.config.validated", resource_type="ai_provider_config", resource_id=cfg.id, metadata_json={"provider": provider, "valid": valid}))
        await db.commit()

    return AIValidateResponse(
        valid=valid,
        provider=provider,
        model_id=model_id,
        available_models=models,
        capabilities=caps,
        message="Provider connection verified." if valid else "Provider did not confirm validity.",
    )


@router.get("/config", response_model=AIConfigOut | None)
async def get_ai_config(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> AIConfigOut | None:
    cfg = await db.scalar(
        select(AIProviderConfig).where(AIProviderConfig.user_id == user.id, AIProviderConfig.is_active.is_(True))
    )
    return _to_out(cfg) if cfg else None


@router.delete("/config", status_code=status.HTTP_204_NO_CONTENT)
async def delete_ai_config(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> None:
    cfgs = (await db.scalars(select(AIProviderConfig).where(AIProviderConfig.user_id == user.id))).all()
    for c in cfgs:
        await db.delete(c)
    db.add(AuditLog(user_id=user.id, event_type="ai.config.deleted", resource_type="ai_provider_config"))
    await db.commit()
