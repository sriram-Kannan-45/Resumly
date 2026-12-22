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

## 6. Roadmap

- **Sprint 1 (Current):** PWA shell, Universal BYOK API Adapter + Capability Probe, stateless SSRF relay, WebCrypto key vault, IndexedDB storage, PII Redactor, DOCX/PDF/TXT parser with XY-cut column sorting, 6-layer deterministic Fact Validator, ATS Analyzer (25/20/20/20/15), and automated test suite.
- **Sprint 2:** Full AI Resume Customization pipeline (`P03`–`P08`) with immutable metadata injection, repair/auto-revert loop, `missing_skills` → `user_verified` workflow, and side-by-side diff editor.
- **Sprint 3:** ATS-safe templates + client-side DOCX (`docx`) & PDF (`pdfmake`/`pdf-lib`) export + independent round-trip parse verification + lazy WASM OCR (`tesseract.js`) for scanned PDFs.
- **Sprint 4:** Resume history versioning, mobile/desktop polish, Playwright E2E responsive tests, optional Capacitor (Android/iOS) or Tauri (Windows/macOS) wrappers.
