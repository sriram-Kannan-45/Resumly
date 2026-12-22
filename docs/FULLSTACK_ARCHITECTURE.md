# AutoApply AI — Full-Stack Architecture (Flutter + FastAPI BYOK)

AutoApply AI is a **Bring Your Own Key (BYOK)** AI-powered job discovery, resume customization, job matching, and application management platform targeting **Windows Desktop** and **Android Mobile** via a shared **Flutter (Material 3)** client and a **Python / FastAPI** backend.

> **No Local AI Models.** Gemma, Ollama, and LiteRT-LM are not used. Users supply their own API key from a supported provider (OpenAI, Google Gemini, Anthropic Claude, Groq, or a custom HTTPS OpenAI-compatible endpoint).

> **Legacy PWA Backup.** The earlier React/TypeScript client-side PWA (`50e6f27`) is preserved intact on the `legacy-pwa` branch (`origin/legacy-pwa`).

---

## 1. Repository Layout

```text
apps/
  flutter_app/            # Shared Windows + Android client (Flutter 3.50+, Riverpod, Dio)
    lib/
      app/theme/          # Light SaaS palette (#F8FAFC background, #10B981 Emerald)
      core/               # Token store, Dio refresh interceptor, Riverpod providers, widgets
      features/           # 12 navigation modules + Auth
    test/                 # Widget tests
services/
  api/                    # FastAPI + SQLAlchemy 2.x (async) + Alembic + Celery worker
    app/
      ai/                 # Provider adapters, SSRF-safe JSON extraction, 6-layer fact validator, agents
      api/v1/             # Auth, AI config, resumes/profile/export, portals/jobs/applications/analytics
      core/               # Settings, PII-scrubbing structlog, Argon2id/JWT, AES-256-GCM envelope crypto, SSRF guard
      db/                 # Async engine & session (enables SQLite foreign keys)
      models/             # 23 normalized SQLAlchemy ORM tables
      portals/            # Official public read APIs & honest handoff-only adapters
      schemas/            # Pydantic v2 DTOs
      services/           # Resume parser (PyMuPDF + pypdf fallback, python-docx) & DOCX/PDF exporter
      workers/            # Celery app (Redis broker/backend)
    migrations/           # Alembic migrations (0001_initial_schema.py)
    tests/                # Full pytest integration & security suite
docker-compose.yml        # PostgreSQL 16, Redis 7, FastAPI api, Celery worker
```

---

## 2. Database Schema (23 Tables)

Managed via Alembic (`services/api/migrations/versions/0001_initial_schema.py`):

- **Identity & Auth:** `users`, `user_sessions`, `auth_tokens`, `user_profiles`, `audit_logs`
- **BYOK AI Config:** `ai_provider_configs` (AES-256-GCM envelope-encrypted `encrypted_api_key` + `encrypted_dek`, AAD bound to `user_id:provider:cfg_id`)
- **Resumes & Facts:** `resumes`, `candidate_profiles`, `candidate_skills`, `education`, `experience`, `projects`, `certifications`
- **Jobs & Portals:** `job_sources`, `portal_connections`, `jobs`, `job_requirements`, `job_matches`
- **Tailoring & ATS:** `generated_resumes`, `ats_reports`
- **Applications:** `applications` (`UNIQUE(user_id, job_id)` + `idempotency_key`), `application_answers`, `application_events`

---

## 3. Security & Honesty Guarantees

1. **Envelope Encryption:** Provider API keys are encrypted with AES-256-GCM using a per-record DEK wrapped by `MASTER_ENCRYPTION_KEY` (KEK) with AAD binding. Plaintext keys never reach Flutter, logs, or API responses (masked suffix only).
2. **Mandatory AI Gate:** AI-powered routes check `require_validated_ai_config` and return `HTTP 412 AI_CONFIG_REQUIRED` until a user key passes a real provider authentication probe.
3. **SSRF Protection:** Custom OpenAI-compatible URLs and outbound requests enforce HTTPS-only, block loopback/private/link-local/metadata/IPv4-mapped IPv6 ranges, and defend against DNS rebinding.
4. **Zero Hallucination & Deterministic ATS:** Every generated resume passes a 6-layer factual consistency check against the verified candidate profile. Missing job skills are listed separately and never injected. ATS scoring uses transparent weights (Keywords 25%, Structure 20%, Skills 20%, Readability 20%, Completeness 15%) labeled strictly as an internal estimate.
5. **Human Approval & Duplicate Prevention:** Applications cannot submit without explicit user approval (`status == approved` enforced server-side with `HTTP 409`). Duplicate applications for the same job are rejected.

---

## 4. Job Portal Feasibility Matrix

| Portal | Integration Tier | Discovery | OAuth Login | Auto-Submit | Notes |
| --- | --- | :---: | :---: | :---: | --- |
| **Greenhouse** | Official Public Read | Yes | No | No | Public boards read API; guided manual apply handoff |
| **Lever** | Official Public Read | Yes | No | No | Public postings read API; guided manual apply handoff |
| **Ashby** | Official Public Read | Yes | No | No | Public job board read API; guided manual apply handoff |
| **Company Careers** | Manual / URL | Manual | No | No | User-provided JD or link |
| **LinkedIn** | Partner-Gated | No | Partner only | Partner only | No public job search/apply API for self-serve apps |
| **Indeed** | Partner-Gated | No | Partner only | Partner only | Legacy Publisher Search API retired; Partner-only apply |
| **Naukri, Internshala, Unstop, Foundit, Cutshort, Wellfound** | Handoff Only | No | No | No | No public candidate search/apply API; guided handoff only |

Connecting unsupported portals returns `HTTP 501`. No portal passwords are requested or stored, no unauthorized scraping is performed, and no CAPTCHA/OTP/MFA controls are bypassed.

---

## 5. Development & Build Setup

### Backend (Local SQLite Dev)
```powershell
cd services/api
python -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
Copy-Item .env.example .env
.\.venv\Scripts\alembic upgrade head
.\.venv\Scripts\uvicorn app.main:app --reload --port 8000
```
Run tests:
```powershell
.\.venv\Scripts\python -m pytest -v
```
> Note: On Windows hosts where PyMuPDF native DLLs fail to load, `resume_parser.py` automatically falls back to pure-Python `pypdf`.

### Production Stack (Docker)
```bash
cp services/api/.env.example services/api/.env
# Set strong JWT_SECRET_KEY and base64 32-byte MASTER_ENCRYPTION_KEY in services/api/.env
docker compose up --build
```
Optional LibreOffice can be installed in the container image for server-side DOCX-to-PDF rendering; by default PDF export uses `ReportLab`.

### Flutter Client (Windows & Android)
```powershell
cd apps/flutter_app
flutter create --platforms=windows,android .   # run once on a machine with native SDKs
flutter pub get
flutter analyze
flutter test
flutter run -d windows --dart-define=API_BASE_URL=http://127.0.0.1:8000/api/v1
flutter run -d android --dart-define=API_BASE_URL=http://10.0.2.2:8000/api/v1
```
Compiling native binaries requires:
- **Windows `.exe`:** Visual Studio Build Tools with *Desktop development with C++*
- **Android `.apk`/`.aab`:** Android SDK + **JDK 17+**
