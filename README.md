# AutoApply AI (`Resumly`)

**Full-Stack BYOK AI-Powered Job Discovery, Resume Customization & Application Platform (Windows + Android).**

> **No local AI model.** Users connect their own API key from **OpenAI, Google Gemini, Anthropic Claude, Groq**, or a custom HTTPS OpenAI-compatible endpoint. API keys are **AES-256-GCM envelope-encrypted** on the backend and **never** returned in full or embedded in Flutter.

*(The earlier standalone React/TS PWA is safely preserved on the `legacy-pwa` branch.)*

## Repository Structure

```text
apps/flutter_app/     # Flutter Material 3 (Light Emerald #10B981) — Windows & Android
                      # Riverpod + Dio + flutter_secure_storage + 12 modular screens
services/api/         # Python FastAPI + Pydantic v2 + SQLAlchemy 2.x + Alembic (22+1 tables)
                      # PostgreSQL (prod) / SQLite (dev+tests) + Redis/Celery + ReportLab/python-docx
docker-compose.yml    # Postgres 16 + Redis 7 + FastAPI + Celery worker
```

## Key Guarantees

- **Mandatory AI Configuration Gate:** AI resume generation, matching, and application preparation return `HTTP 412 AI_CONFIG_REQUIRED` until a provider API key is saved and confirmed live via `/api/v1/ai/validate`.
- **Zero-Hallucination Fact Validation:** Immutable candidate fields injected verbatim from DB records; 6-layer deterministic validator flags/blocks invented skills, metrics, dates, or missing citations and auto-reverts unsupported summaries.
- **Honest Job Portal Adapters:**
  - **Official Public Read APIs:** Greenhouse, Lever, Ashby (+ Manual Company Career Page JD).
  - **Partner-Gated / Guided Handoff:** LinkedIn, Indeed.
  - **Manual Handoff Only (no scraping, no passwords stored):** Naukri, Internshala, Unstop, Foundit, Cutshort, Wellfound.
- **Explicit User Approval Gate:** Zero submissions without `approved` status (`HTTP 409 APPROVAL_REQUIRED`) and DB-enforced duplicate prevention (`idempotency_key` + `UNIQUE(user_id, job_id)`).
- **Transparent ATS Estimate:** Internal compatibility rubric (25% Keyword, 20% Structure, 20% Skills, 20% Readability, 15% Completeness) — explicitly labeled as an estimate, not a guaranteed vendor score.

## Quick Start

### 1. Backend API (`services/api/`)
```bash
cd services/api
cp .env.example .env          # Set strong random JWT_SECRET_KEY & MASTER_ENCRYPTION_KEY
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt
.venv/Scripts/alembic upgrade head
.venv/Scripts/uvicorn app.main:app --reload --port 8000
```
Or via Docker Compose:
```bash
docker compose up --build
```

### 2. Backend Tests
```bash
cd services/api
.venv/Scripts/python -m pytest -v
```

### 3. Flutter Frontend (`apps/flutter_app/`)
```bash
cd apps/flutter_app
flutter pub get
flutter analyze
flutter test
# Windows desktop:
flutter run -d windows --dart-define=API_BASE_URL=http://127.0.0.1:8000/api/v1
# Android emulator:
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:8000/api/v1
```
