# Resumly (AutoApply AI) — Architecture (BYOK, API-Only, Any Device)

**Status:** Active Architecture (replaces the earlier local Gemma 4 E4B Phase 0 draft — local model files and `.venv` have been removed).

## 1. Core Principles

1. **Zero Local AI Model:** No multi-GB weight downloads, no GPU requirement, no OS-specific inference binaries.
2. **Any Model API (BYOK):** Supports OpenAI, OpenRouter, Google Gemini, Anthropic Claude, Groq, DeepSeek, Mistral, Together AI, xAI, Azure OpenAI, and any custom OpenAI-compatible `base_url`.
3. **Any Device:** Responsive **React + TypeScript + Vite PWA** installs and runs on Android, iOS, Windows, macOS, Linux, and Chromebooks.
4. **Model-Agnostic Reliability:** Works well across flagship, mini/flash, reasoning, and custom endpoints via Capability Probe, 3-tier structured JSON negotiation, adaptive prompt decomposition, Zod validation, and deterministic repair/revert gates.
5. **Strict Factual Integrity:** No LLM output is trusted blindly. Metadata fields (company, title, dates, degrees, certs, contact) stay anchored to immutable `fact_id` records, and the 6-layer deterministic validator blocks invented skills, numbers, metrics, and dates.
6. **Privacy in API Mode:** Resume text is transmitted **only** to the user-selected endpoint. Default-ON **PII Redaction** swaps candidate name, email, phone, and URLs with placeholders before leaving the device, then restores them locally. API keys stay encrypted client-side (WebCrypto AES-256-GCM) or strictly in-memory for the session.

## 2. System Flow

```mermaid
flowchart TD
    UI["Responsive PWA UI\n(Mobile Bottom Nav / Desktop Rail)"]
    CORE["Client-Side Core Engine (TypeScript)\nParser | Fact Registry | PII Redactor\nUniversal LLM Adapter | Fact Validator | ATS Engine"]
    IDB[("IndexedDB (Dexie)\nProfiles, JDs, Encrypted API Keys")]
    RELAY["Stateless CORS Relay (server/relay.mjs)\nSSRF Firewall | Zero Logs | Zero Disk"]
    API["User-Selected Model API\nOpenAI | Anthropic | Gemini | Custom URL"]

    UI <--> CORE
    CORE <--> IDB
    CORE -->|"Direct HTTPS (CORS-enabled APIs)"| API
    CORE -->|"Pass-through HTTPS (CORS-blocked APIs)"| RELAY --> API
```

## 3. Universal API Adapter (`src/core/llm/`)

| Tier | Mechanism | Trigger |
| :--- | :--- | :--- |
| **Tier 1** | Native `json_schema (strict: true)` / Gemini `responseSchema` / Anthropic forced `tool_use` | Capability probe passes or provider preset supports strict schema |
| **Tier 2** | `response_format: { type: "json_object" }` + compact schema instructions | Endpoint rejects strict schema (`400`/`422`) |
| **Tier 3** | Prompt-only + strip `<think>...</think>` & fences + balanced JSON extractor + safe repair + **max 2 repair calls** with Zod error feedback | Custom, older, or reasoning APIs returning wrapped/noisy JSON |

Additional automatic compatibility handling:
- Drops `temperature` automatically if a reasoning model rejects it.
- Merges `system` messages into the first `user` message if an endpoint rejects `system`.
- Switches `max_tokens` ↔ `max_completion_tokens` on rejection.
- Exponential backoff with jitter for `429`/`502`/`503`/`504`, respecting `Retry-After`.
- Token count & optional cost estimate shown before sending.

## 4. ATS Compatibility Weights (Deterministic)

| Category | Weight |
| :--- | :--- |
| Keyword relevance | **25%** |
| Section structure | **20%** |
| Skill coverage | **20%** |
| Document readability | **20%** |
| Content completeness | **15%** |
| **Total** | **100%** |

> Always displayed with an explicit disclaimer: **internal compatibility indicator only — not an actual ATS vendor score or guarantee of passing.**

## 5. Relay Security (`server/relay.mjs` + `server/ssrf.mjs`)

- Zero external npm dependencies (uses Node built-ins only).
- Exposes only `GET /health` and `POST /v1/relay/chat`.
- **SSRF Defense:** Enforces HTTPS-only by default; blocks `localhost`, `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `0.0.0.0/8`, `::1`, `fc00::/7`, `fe80::/10`, and resolves DNS records before forwarding to prevent DNS rebinding.
- Caps payload size (1 MB) and enforces request timeout + upstream abort propagation.
- Never logs prompts, responses, candidate info, or API keys. Never writes to disk.
- For self-hosted local network testing against a user's own local HTTP server, operators can opt in explicitly via `ALLOW_PRIVATE_TARGETS=true`.

## 6. MVP Sprint Status (All 4 Complete)

- **Sprint 1 (Done):** PWA shell, Universal BYOK API Adapter + Capability Probe, stateless SSRF relay, WebCrypto key vault, IndexedDB storage, PII Redactor, DOCX/PDF/TXT parser with XY-cut column sorting, 6-layer deterministic Fact Validator, ATS Analyzer (25/20/20/20/15).
- **Sprint 2 (Done):** Multi-stage AI Resume Customization pipeline (`P01`–`P08`) with immutable metadata injection, max-2 repair + deterministic auto-revert loop, `missing_skills` → `user_verified` workflow, deterministic reorder fallback, Dexie v2 version history.
- **Sprint 3 (Done):** 4 ATS-safe single-column templates, client-side DOCX (`docx`) & PDF (`pdf-lib` + WinAnsi sanitizer) exporters, independent round-trip parse verification, and lazy-loaded WASM OCR (`tesseract.js`).
- **Sprint 4 (Done):** Version History view, Preview / Diff vs Master / Live-Revalidated Inline Editor, editable candidate profile & skills, responsive mobile/desktop navigation, and comprehensive automated test suite.

### Post-MVP Extensions (Optional Sprint 5+)
- Job discovery, matching, recommendation, approval-gated form preparation, and application tracking (permitted APIs only — no CAPTCHA/OTP bypass).
- Playwright browser E2E suite and optional native store wrappers (Capacitor Android/iOS or Tauri Windows/macOS).
