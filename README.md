# Resumly (AutoApply AI)

**Bring Your Own Model API (BYOK) — works on any phone, tablet, laptop, or PC.**

No local AI model downloads, no GPU requirement, no locked vendor. Plug in **any model API** (OpenAI, Anthropic Claude, Google Gemini, OpenRouter, Groq, DeepSeek, Mistral, Together AI, xAI, Azure OpenAI, or any custom OpenAI-compatible endpoint) and parse, tailor, fact-check, preview, edit, and export ATS-friendly resumes from one responsive Progressive Web App (PWA).

## All 4 MVP Sprints Complete

- **Sprint 1 — Foundation & Universal API:**
  - 11 provider presets + custom OpenAI-compatible URL/headers (`src/core/llm/`).
  - **Automatic Capability Probe** + **3-Tier Structured JSON Engine** (strict schema → JSON object → `<think>`-stripping balanced extractor + max 2 Zod repair calls).
  - **Stateless SSRF-Protected CORS Relay** (`server/relay.mjs`, `server/ssrf.mjs`): zero dependencies, zero logs, zero disk writes.
  - **Privacy & Security:** Default-ON **PII Redaction** (`src/core/privacy/piiRedactor.ts`), WebCrypto **AES-256-GCM + PBKDF2** key vault (`src/core/crypto/vault.ts`) or memory-only mode, one-click wipe.
  - **Parser, Validator & ATS Engine:** DOCX/PDF/TXT parser with XY-cut multi-column sorter (`src/core/parser/`), 6-layer deterministic Fact Validator (`src/core/validation/`), ATS Analyzer with **25 / 20 / 20 / 20 / 15** weights + transparent disclaimer (`src/core/ats/`).
- **Sprint 2 — AI Customization Pipeline (`P01`–`P08`):**
  - Multi-stage tailoring (`src/core/customizer/pipeline.ts`): PII mask → `P03` Match → `P04` Summary → `P05` Bullets → **immutable metadata injection** → 6-layer Fact Check → **max 2 targeted repairs** → **deterministic auto-revert** → `P08` Quality Review → ATS re-evaluation.
  - Separate `missing_skills` panel with explicit **`+ I have this` (`user_verified`)** confirmation flow.
  - Instant offline **Deterministic Reorder** mode (0 API tokens).
- **Sprint 3 — Templates, Export, Round-Trip Check & Lazy OCR:**
  - 4 single-column ATS-safe templates (`src/core/templates/catalog.ts`): *Modern Clean Sans*, *Classic Executive*, *Technical Compact*, *Academic & Entry*.
  - Client-side **`.docx`** (`docx`) and **`.pdf`** (`pdf-lib` with WinAnsi symbol sanitizer + multi-page flow) exporters (`src/core/export/`).
  - Independent **Round-Trip ATS Parse Check** (`roundTripCheck.ts`) confirming token preservation & zero layout tables/text boxes.
  - Lazy-loaded local browser OCR (`tesseract.js`) for scanned PDFs (`ocrFallback.ts`).
- **Sprint 4 — History, Live Diff/Editor & Responsive PWA:**
  - Dexie v2 local version history (`generatedResumes`) keeping master resume untouched across job applications.
  - Preview / **Side-by-Side Diff vs Master** / **Inline Editor** with live Fact + ATS re-validation.
  - Mobile bottom-nav + desktop sidebar responsive layout.

## Quick Start

```bash
npm install

# Terminal 1: Start stateless CORS relay (needed for CORS-blocked APIs like Anthropic or custom endpoints)
npm run dev:relay

# Terminal 2: Start PWA (accessible on PC and LAN mobile devices)
npm run dev
```

## Verification Commands

```bash
npm run typecheck   # Strict TypeScript check
npm test            # Full Vitest suite (11 files)
npm run build       # Production PWA build
```

## Docs

- [ARCHITECTURE.md](docs/ARCHITECTURE.md) — Architecture, security model, and sprint summary.
