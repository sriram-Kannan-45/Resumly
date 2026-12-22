from __future__ import annotations

from typing import Any

import httpx

from app.ai.adapters.base import AIProviderAdapter, AIProviderError, ProviderCallResult


class OpenAICompatibleAdapter(AIProviderAdapter):
    provider_id = "openai"
    display_name = "OpenAI"
    default_base_url = "https://api.openai.com/v1"
    notes = "Supports strict json_schema and live /v1/models discovery."

    @property
    def base_url(self) -> str:
        return self.base_url_override or self.default_base_url

    def _headers(self) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }

    async def list_models(self) -> list[str]:
        resp = await self._request("GET", f"{self.base_url}/models", headers=self._headers())
        if resp.status_code >= 400:
            raise AIProviderError("MODEL_LIST_FAILED", f"Failed to list models (HTTP {resp.status_code}).")
        data = resp.json()
        items = data.get("data", []) if isinstance(data, dict) else []
        ids = sorted({str(m["id"]) for m in items if isinstance(m, dict) and m.get("id")})
        return ids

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
        active_tier = tier
        include_temp = True
        include_sys = True

        for _ in range(5):
            active_messages = messages if include_sys else [
                {"role": "user", "content": "\n\n".join(m["content"] for m in messages)}
            ]
            payload: dict[str, Any] = {
                "model": self.model_id,
                "messages": active_messages,
                "max_tokens": max_output_tokens,
            }
            if include_temp:
                payload["temperature"] = temperature
            if active_tier == 1 and json_schema:
                payload["response_format"] = {
                    "type": "json_schema",
                    "json_schema": {"name": schema_name, "strict": True, "schema": json_schema},
                }
            elif active_tier == 2:
                payload["response_format"] = {"type": "json_object"}

            resp = await self._request(
                "POST",
                f"{self.base_url}/chat/completions",
                headers=self._headers(),
                json=payload,
            )
            if resp.status_code in (400, 422):
                err_low = resp.text.lower()
                if include_temp and "temperature" in err_low:
                    include_temp = False
                    continue
                if include_sys and "system" in err_low:
                    include_sys = False
                    continue
                if active_tier == 1 and any(k in err_low for k in ("json_schema", "response_format", "schema")):
                    active_tier = 2
                    continue
                if active_tier == 2 and any(k in err_low for k in ("json_object", "response_format")):
                    active_tier = 3
                    continue
                raise AIProviderError("BAD_REQUEST", f"Provider rejected request (HTTP {resp.status_code}).", status_code=resp.status_code)
            if resp.status_code >= 400:
                raise AIProviderError("PROVIDER_DOWN", f"Provider error (HTTP {resp.status_code}).", status_code=resp.status_code)

            data = resp.json()
            choices = data.get("choices", [])
            text = choices[0].get("message", {}).get("content", "") if choices else ""
            if not text:
                raise AIProviderError("INVALID_RESPONSE", "Provider returned an empty message.")
            usage = data.get("usage", {}) or {}
            return ProviderCallResult(
                text=str(text),
                used_tier=active_tier,
                prompt_tokens=usage.get("prompt_tokens"),
                completion_tokens=usage.get("completion_tokens"),
            )

        raise AIProviderError("BAD_REQUEST", "Exhausted compatibility fallback steps.")


class GroqAdapter(OpenAICompatibleAdapter):
    provider_id = "groq"
    display_name = "Groq"
    default_base_url = "https://api.groq.com/openai/v1"
    notes = "High-speed OpenAI-compatible API with live model listing."


class CustomOpenAIAdapter(OpenAICompatibleAdapter):
    provider_id = "custom"
    display_name = "Custom OpenAI-Compatible"
    default_base_url = ""
    requires_base_url = True
    notes = "Any user-provided HTTPS OpenAI-compatible endpoint (SSRF-protected)."


class GeminiAdapter(AIProviderAdapter):
    provider_id = "gemini"
    display_name = "Google Gemini"
    default_base_url = "https://generativelanguage.googleapis.com/v1beta"
    notes = "Uses native responseSchema + live /v1beta/models listing."

    @property
    def base_url(self) -> str:
        return self.base_url_override or self.default_base_url

    def _headers(self) -> dict[str, str]:
        return {"x-goog-api-key": self.api_key, "Content-Type": "application/json"}

    async def list_models(self) -> list[str]:
        resp = await self._request("GET", f"{self.base_url}/models", headers=self._headers())
        if resp.status_code >= 400:
            raise AIProviderError("MODEL_LIST_FAILED", f"Failed to list Gemini models (HTTP {resp.status_code}).")
        data = resp.json()
        models: list[str] = []
        for m in data.get("models", []):
            methods = m.get("supportedGenerationMethods", [])
            name = str(m.get("name", "")).removeprefix("models/")
            if name and "generateContent" in methods:
                models.append(name)
        return sorted(set(models))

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
        sys_parts = [m["content"] for m in messages if m["role"] == "system"]
        contents = [
            {"role": "model" if m["role"] == "assistant" else "user", "parts": [{"text": m["content"]}]}
            for m in messages
            if m["role"] != "system"
        ]
        gen_cfg: dict[str, Any] = {"temperature": temperature, "maxOutputTokens": max_output_tokens}
        if tier == 1 and json_schema:
            gen_cfg["responseMimeType"] = "application/json"
            gen_cfg["responseSchema"] = json_schema
        elif tier == 2:
            gen_cfg["responseMimeType"] = "application/json"

        payload: dict[str, Any] = {"contents": contents, "generationConfig": gen_cfg}
        if sys_parts:
            payload["systemInstruction"] = {"parts": [{"text": "\n\n".join(sys_parts)}]}

        resp = await self._request(
            "POST",
            f"{self.base_url}/models/{self.model_id}:generateContent",
            headers=self._headers(),
            json=payload,
        )
        if resp.status_code >= 400:
            raise AIProviderError("BAD_REQUEST", f"Gemini rejected request (HTTP {resp.status_code}).", status_code=resp.status_code)
        data = resp.json()
        cands = data.get("candidates", [])
        parts = cands[0].get("content", {}).get("parts", []) if cands else []
        text = "".join(str(p.get("text", "")) for p in parts if isinstance(p, dict))
        if not text:
            raise AIProviderError("INVALID_RESPONSE", "Gemini returned empty text.")
        usage = data.get("usageMetadata", {}) or {}
        return ProviderCallResult(
            text=text,
            used_tier=tier,
            prompt_tokens=usage.get("promptTokenCount"),
            completion_tokens=usage.get("candidatesTokenCount"),
        )


class AnthropicAdapter(AIProviderAdapter):
    provider_id = "anthropic"
    display_name = "Anthropic Claude"
    default_base_url = "https://api.anthropic.com/v1"
    notes = "Uses forced tool_use JSON schema + live /v1/models listing."

    @property
    def base_url(self) -> str:
        return self.base_url_override or self.default_base_url

    def _headers(self) -> dict[str, str]:
        return {
            "x-api-key": self.api_key,
            "anthropic-version": "2023-06-01",
            "Content-Type": "application/json",
        }

    async def list_models(self) -> list[str]:
        resp = await self._request("GET", f"{self.base_url}/models", headers=self._headers())
        if resp.status_code >= 400:
            raise AIProviderError("MODEL_LIST_FAILED", f"Failed to list Anthropic models (HTTP {resp.status_code}).")
        data = resp.json()
        items = data.get("data", []) if isinstance(data, dict) else []
        return sorted({str(m["id"]) for m in items if isinstance(m, dict) and m.get("id")})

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
        sys_parts = [m["content"] for m in messages if m["role"] == "system"]
        convo = [{"role": m["role"], "content": m["content"]} for m in messages if m["role"] != "system"]
        payload: dict[str, Any] = {
            "model": self.model_id,
            "max_tokens": max_output_tokens,
            "temperature": temperature,
            "messages": convo,
        }
        if sys_parts:
            payload["system"] = "\n\n".join(sys_parts)
        if tier == 1 and json_schema:
            payload["tools"] = [
                {"name": schema_name, "description": "Structured JSON output.", "input_schema": json_schema}
            ]
            payload["tool_choice"] = {"type": "tool", "name": schema_name}

        resp = await self._request(
            "POST",
            f"{self.base_url}/messages",
            headers=self._headers(),
            json=payload,
        )
        if resp.status_code >= 400:
            raise AIProviderError("BAD_REQUEST", f"Anthropic rejected request (HTTP {resp.status_code}).", status_code=resp.status_code)
        data = resp.json()
        blocks = data.get("content", [])
        usage = data.get("usage", {}) or {}
        import json as _json
        for b in blocks:
            if isinstance(b, dict) and b.get("type") == "tool_use":
                return ProviderCallResult(
                    text=_json.dumps(b.get("input", {})),
                    used_tier=1,
                    prompt_tokens=usage.get("input_tokens"),
                    completion_tokens=usage.get("output_tokens"),
                )
        text = "".join(str(b.get("text", "")) for b in blocks if isinstance(b, dict) and b.get("type") == "text")
        if not text:
            raise AIProviderError("INVALID_RESPONSE", "Anthropic returned empty content.")
        return ProviderCallResult(
            text=text,
            used_tier=tier,
            prompt_tokens=usage.get("input_tokens"),
            completion_tokens=usage.get("output_tokens"),
        )


ADAPTER_REGISTRY: dict[str, type[AIProviderAdapter]] = {
    "openai": OpenAICompatibleAdapter,
    "gemini": GeminiAdapter,
    "anthropic": AnthropicAdapter,
    "groq": GroqAdapter,
    "custom": CustomOpenAIAdapter,
}


def build_adapter(
    provider: str,
    *,
    api_key: str,
    model_id: str,
    base_url_override: str | None = None,
    client: httpx.AsyncClient | None = None,
) -> AIProviderAdapter:
    cls = ADAPTER_REGISTRY.get(provider)
    if not cls:
        raise AIProviderError("UNSUPPORTED_PROVIDER", f"Unsupported AI provider: {provider}")
    if provider == "custom" and not base_url_override:
        raise AIProviderError("BAD_REQUEST", "Custom provider requires an HTTPS base_url_override.")
    return cls(api_key=api_key, model_id=model_id, base_url_override=base_url_override, client=client)


def list_provider_catalog() -> list[dict[str, Any]]:
    return [
        {
            "id": cls.provider_id,
            "label": cls.display_name,
            "requires_base_url": cls.requires_base_url,
            "supports_model_listing": cls.supports_model_listing,
            "notes": cls.notes,
        }
        for cls in ADAPTER_REGISTRY.values()
    ]
