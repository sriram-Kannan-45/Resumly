from __future__ import annotations

import asyncio
import random
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any

import httpx

from app.core.config import get_settings
from app.core.ssrf import validate_outbound_url


class AIProviderError(Exception):
    def __init__(self, code: str, message: str, *, status_code: int | None = None, retryable: bool = False):
        super().__init__(message)
        self.code = code
        self.status_code = status_code
        self.retryable = retryable


@dataclass
class ProviderCapabilities:
    json_tier: int = 1
    supports_system_role: bool = True
    supports_temperature: bool = True
    supports_model_listing: bool = True
    notes: list[str] = field(default_factory=list)


@dataclass
class ProviderCallResult:
    text: str
    used_tier: int
    prompt_tokens: int | None = None
    completion_tokens: int | None = None


class AIProviderAdapter(ABC):
    provider_id: str
    display_name: str
    requires_base_url: bool = False
    supports_model_listing: bool = True
    notes: str = ""

    def __init__(self, *, api_key: str, model_id: str, base_url_override: str | None = None, client: httpx.AsyncClient | None = None):
        self.api_key = api_key.strip()
        self.model_id = model_id.strip()
        self.base_url_override = base_url_override.strip().rstrip("/") if base_url_override else None
        self._external_client = client

    async def _request(self, method: str, url: str, **kwargs: Any) -> httpx.Response:
        settings = get_settings()
        safe_url = validate_outbound_url(url, allow_private=settings.allow_private_ai_endpoints)
        for attempt in range(3):
            try:
                if self._external_client is not None:
                    resp = await self._external_client.request(method, safe_url, timeout=60.0, **kwargs)
                else:
                    async with httpx.AsyncClient(timeout=60.0, follow_redirects=False) as client:
                        resp = await client.request(method, safe_url, **kwargs)
            except httpx.TimeoutException as exc:
                if attempt < 2:
                    await asyncio.sleep(0.5 * (2**attempt))
                    continue
                raise AIProviderError("PROVIDER_TIMEOUT", "AI provider request timed out.", retryable=True) from exc
            except httpx.HTTPError as exc:
                raise AIProviderError("PROVIDER_UNAVAILABLE", "Failed to reach AI provider endpoint.", retryable=True) from exc

            if resp.status_code in (401, 403):
                raise AIProviderError("INVALID_API_KEY", f"Provider rejected API key (HTTP {resp.status_code}).", status_code=resp.status_code)
            if resp.status_code == 404:
                raise AIProviderError("MODEL_UNAVAILABLE", "Requested model or endpoint was not found (HTTP 404).", status_code=404)
            if resp.status_code in (429, 502, 503, 504):
                if attempt < 2:
                    retry_after = resp.headers.get("retry-after")
                    delay = float(retry_after) if retry_after and retry_after.isdigit() else (0.5 * (2**attempt) + random.uniform(0, 0.2))
                    await asyncio.sleep(min(delay, 5.0))
                    continue
                code = "RATE_LIMIT" if resp.status_code == 429 else "PROVIDER_DOWN"
                raise AIProviderError(code, f"Provider temporarily unavailable (HTTP {resp.status_code}).", status_code=resp.status_code, retryable=True)
            return resp
        raise AIProviderError("PROVIDER_DOWN", "Exceeded retry attempts.", retryable=True)

    @abstractmethod
    async def list_models(self) -> list[str]:
        ...

    @abstractmethod
    async def generate_text(
        self,
        messages: list[dict[str, str]],
        *,
        json_schema: dict[str, Any] | None = None,
        schema_name: str = "response",
        tier: int = 1,
        temperature: float = 0.1,
        max_output_tokens: int = 1200,
    ) -> ProviderCallResult:
        ...

    async def validate_connection(self) -> tuple[bool, list[str], dict[str, Any]]:
        models: list[str] = []
        if self.supports_model_listing:
            try:
                models = await self.list_models()
            except AIProviderError as exc:
                if exc.code == "INVALID_API_KEY":
                    raise
                models = []

        probe_schema = {
            "type": "object",
            "properties": {"ok": {"type": "boolean"}},
            "required": ["ok"],
            "additionalProperties": False,
        }
        last_err: Exception | None = None
        for tier in (1, 2, 3):
            try:
                res = await self.generate_text(
                    [
                        {"role": "system", "content": "Return compact JSON only."},
                        {"role": "user", "content": "Set ok to true."},
                    ],
                    json_schema=probe_schema,
                    schema_name="connection_probe",
                    tier=tier,
                    temperature=0.0,
                    max_output_tokens=60,
                )
                return (
                    True,
                    models,
                    {
                        "json_tier": res.used_tier,
                        "supports_model_listing": bool(models),
                        "verified_model_in_list": (self.model_id in models) if models else None,
                    },
                )
            except AIProviderError as exc:
                if exc.code in ("INVALID_API_KEY", "MODEL_UNAVAILABLE"):
                    raise
                last_err = exc
        raise last_err or AIProviderError("INVALID_RESPONSE", "Provider did not pass connection probe.")
