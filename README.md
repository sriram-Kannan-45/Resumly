# Resumly (AutoApply AI)

**Bring Your Own Model API (BYOK) — works on any phone, tablet, laptop, or PC.**

No local AI model downloads, no GPU requirement, no locked vendor. Plug in **any model API** (OpenAI, Anthropic Claude, Google Gemini, OpenRouter, Groq, DeepSeek, Mistral, Together AI, xAI, Azure OpenAI, or any custom OpenAI-compatible endpoint) and parse, analyze, fact-check, and evaluate resumes from one responsive Progressive Web App (PWA).

## Sprint 1 Highlights

- **Universal Multi-Provider LLM Adapter (`src/core/llm/`):**
  - 11 provider presets + custom OpenAI-compatible URL/headers.
  - **Automatic Capability Probe** ("Test Connection") detecting JSON tier, system-role support, temperature compatibility, reasoning tags, and latency.
  - **3-Tier Structured JSON Engine:** Strict native schema → JSON object mode → resilient text extraction (strips `<think>...</think>` & markdown fences, balanced brace parsing, safe syntax repair) + Zod validation + max 2 targeted repair calls.
  - Retry with exponential backoff + `Retry-After` handling, timeout, cancellation (`AbortController`), token & cost estimation.
- **Stateless SSRF-Protected CORS Relay (`server/relay.mjs`):**
  - Zero dependencies (Node built-ins only), zero disk writes, zero prompt/API-key logging.
  - Strict HTTPS + private/loopback/metadata IP blocking + DNS rebinding protection.
- **Client-Side Privacy & Encryption:**
  - **PII Redaction (`src/core/privacy/piiRedactor.ts`):** Masks candidate name, email, phone, and profile URLs before sending to an API, then restores them locally.
  - **Encrypted Key Vault (`src/core/crypto/vault.ts`):** WebCrypto AES-256-GCM + PBKDF2 passphrase encryption, or **Session-Only (memory-only)** mode.
  - **Local IndexedDB Storage (`src/core/storage/db.ts`):** One-click **Delete All Data & Keys**.
- **Resume Parser, Fact Validator & ATS Engine:**
  - Client-side **DOCX** (`jszip` + `fast-xml-parser` with zip-bomb caps), **PDF** (`pdfjs-dist` with XY-cut multi-column reconstruction), and **TXT** parser with immutable `fact_id` anchoring.
  - **6-Layer Deterministic Factual Consistency Validator** (skill whitelist, metric/number/date conservation, mandatory `source_fact_ids`, scope-inflation warnings, missing-skills separation).
  - **Deterministic ATS Compatibility Analyzer** (Keyword relevance **25%**, Section structure **20%**, Skill coverage **20%**, Document readability **20%**, Content completeness **15%**) with transparent disclaimer.

## Quick Start

```bash
npm install

# Terminal 1: Start the stateless CORS relay (optional for CORS-enabled APIs, required for others)
npm run dev:relay

# Terminal 2: Start the PWA dev server (accessible on PC and LAN mobile devices)
npm run dev
```

## Verification Commands

```bash
npm test            # Run Vitest unit & integration suite
npm run typecheck   # Strict TypeScript check
npm run build       # Production PWA build
```

## Documentation

- [ARCHITECTURE.md](docs/ARCHITECTURE.md) — Current BYOK, API-only, any-device architecture and sprint roadmap.

## Privacy Note

Resumly has **no central database and no telemetry**. Resume data is sent **only** to the API endpoint you configure, with optional PII redaction enabled by default.
