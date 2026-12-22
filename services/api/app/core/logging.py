from __future__ import annotations

import logging
import re
from typing import Any

import structlog

_SENSITIVE_KEYS = {
    "api_key",
    "apikey",
    "authorization",
    "password",
    "password_hash",
    "token",
    "access_token",
    "refresh_token",
    "secret",
    "encrypted_api_key",
    "encrypted_dek",
    "encrypted_oauth_tokens",
    "raw_text",
    "resume_text",
    "jd_text",
    "prompt",
    "email",
    "phone",
}

_EMAIL_RE = re.compile(r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}")
_KEY_RE = re.compile(r"\b(?:sk-[a-zA-Z0-9_-]{12,}|AIza[a-zA-Z0-9_-]{20,}|gsk_[a-zA-Z0-9_-]{16,})\b")


def _scrub(value: Any) -> Any:
    if isinstance(value, str):
        value = _KEY_RE.sub("[REDACTED_KEY]", value)
        value = _EMAIL_RE.sub("[REDACTED_EMAIL]", value)
        return value
    if isinstance(value, dict):
        return {
            k: "[REDACTED]" if str(k).lower() in _SENSITIVE_KEYS else _scrub(v)
            for k, v in value.items()
        }
    if isinstance(value, list):
        return [_scrub(item) for item in value]
    return value


def redact_sensitive_fields(_logger: Any, _method_name: str, event_dict: dict[str, Any]) -> dict[str, Any]:
    return {
        k: "[REDACTED]" if str(k).lower() in _SENSITIVE_KEYS else _scrub(v)
        for k, v in event_dict.items()
    }


def configure_logging() -> None:
    logging.basicConfig(format="%(message)s", level=logging.INFO)
    structlog.configure(
        processors=[
            structlog.processors.add_log_level,
            structlog.processors.TimeStamper(fmt="iso", utc=True),
            redact_sensitive_fields,
            structlog.processors.JSONRenderer(),
        ],
        logger_factory=structlog.stdlib.LoggerFactory(),
        wrapper_class=structlog.stdlib.BoundLogger,
        cache_logger_on_first_use=True,
    )


def get_logger(name: str = "autoapply") -> structlog.stdlib.BoundLogger:
    return structlog.get_logger(name)
