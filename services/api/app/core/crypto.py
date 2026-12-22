from __future__ import annotations

import base64
import os
from dataclasses import dataclass

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.core.config import get_settings


@dataclass(frozen=True)
class EnvelopeCiphertext:
    encrypted_value: str  # base64(nonce_12 || ciphertext_with_tag)
    encrypted_dek: str    # base64(nonce_12 || wrapped_dek_with_tag)
    kms_key_id: str
    fingerprint: str      # masked hint (e.g. sk-...9a2f)


def _load_kek() -> bytes:
    raw = get_settings().master_encryption_key
    try:
        key = base64.b64decode(raw, validate=True)
    except Exception as exc:
        raise ValueError("MASTER_ENCRYPTION_KEY must be valid base64-encoded 32 bytes.") from exc
    if len(key) != 32:
        raise ValueError("MASTER_ENCRYPTION_KEY must decode to exactly 32 bytes (AES-256).")
    return key


def mask_api_key(api_key: str) -> str:
    cleaned = api_key.strip()
    if len(cleaned) <= 8:
        return "****"
    prefix = cleaned[:3] if cleaned.startswith("sk-") else cleaned[:2]
    return f"{prefix}...{cleaned[-4:]}"


def encrypt_secret(plaintext: str, *, aad: str) -> EnvelopeCiphertext:
    """
    AES-256-GCM envelope encryption:
    - Unique random 256-bit DEK per secret row.
    - DEK encrypts plaintext with AAD bound to owner/provider/config_id.
    - KEK (env/KMS) wraps the DEK with AAD bound to kms_key_id.
    """
    settings = get_settings()
    kek = _load_kek()
    dek = os.urandom(32)
    aad_bytes = aad.encode("utf-8")

    data_nonce = os.urandom(12)
    data_ct = AESGCM(dek).encrypt(data_nonce, plaintext.encode("utf-8"), aad_bytes)

    dek_nonce = os.urandom(12)
    dek_aad = f"kek:{settings.kms_key_id}:{aad}".encode("utf-8")
    wrapped_dek = AESGCM(kek).encrypt(dek_nonce, dek, dek_aad)

    return EnvelopeCiphertext(
        encrypted_value=base64.b64encode(data_nonce + data_ct).decode("ascii"),
        encrypted_dek=base64.b64encode(dek_nonce + wrapped_dek).decode("ascii"),
        kms_key_id=settings.kms_key_id,
        fingerprint=mask_api_key(plaintext),
    )


def decrypt_secret(encrypted_value: str, encrypted_dek: str, *, aad: str, kms_key_id: str | None = None) -> str:
    settings = get_settings()
    key_id = kms_key_id or settings.kms_key_id
    kek = _load_kek()

    dek_blob = base64.b64decode(encrypted_dek)
    dek_nonce, wrapped_dek = dek_blob[:12], dek_blob[12:]
    dek_aad = f"kek:{key_id}:{aad}".encode("utf-8")
    dek = AESGCM(kek).decrypt(dek_nonce, wrapped_dek, dek_aad)

    data_blob = base64.b64decode(encrypted_value)
    data_nonce, data_ct = data_blob[:12], data_blob[12:]
    plaintext_bytes = AESGCM(dek).decrypt(data_nonce, data_ct, aad.encode("utf-8"))
    return plaintext_bytes.decode("utf-8")
