from __future__ import annotations

import io
import json
import zipfile

import httpx
import pytest
from docx import Document
from sqlalchemy import select

from app.ai.adapters.providers import build_adapter
from app.ai.fact_validator import validate_factual_consistency
from app.ai.json_extractor import extract_json_object
from app.core.crypto import decrypt_secret, encrypt_secret
from app.core.logging import redact_sensitive_fields
from app.core.ssrf import is_private_or_reserved_ip, validate_outbound_url
from app.db.session import AsyncSessionLocal
from app.models.entities import AIProviderConfig
from app.portals.adapters import GreenhouseAdapter


def _make_sample_docx() -> bytes:
    doc = Document()
    doc.add_paragraph("Asha Verma")
    doc.add_paragraph("asha.verma@example.com | +91 98765 43210")
    doc.add_paragraph("Summary")
    doc.add_paragraph("Backend engineer building reliable Python and FastAPI services.")
    doc.add_paragraph("Skills")
    doc.add_paragraph("Python, FastAPI, PostgreSQL, Docker")
    doc.add_paragraph("Experience")
    doc.add_paragraph("Acme Corp Jan 2022 - Present")
    doc.add_paragraph("- Built REST APIs with FastAPI serving 500 requests per second.")
    doc.add_paragraph("Education")
    doc.add_paragraph("B.Tech Computer Science 2021")
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


@pytest.mark.asyncio
async def test_health_and_honest_portals(client):
    r = await client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"

    portals = (await client.get("/api/v1/portals")).json()
    by_slug = {p["slug"]: p for p in portals}
    assert by_slug["greenhouse"]["integration_tier"] == "official_public"
    assert by_slug["greenhouse"]["capabilities"]["job_discovery"] is True
    assert by_slug["linkedin"]["integration_tier"] == "partner_gated"
    assert by_slug["naukri"]["integration_tier"] == "handoff_only"
    assert by_slug["naukri"]["capabilities"]["application_submission"] is False


@pytest.mark.asyncio
async def test_auth_lifecycle_and_tenant_isolation(client):
    # Register User A
    reg = await client.post("/api/v1/auth/register", json={
        "email": "usera@example.com",
        "password": "StrongPassword123!",
        "full_name": "User A",
    })
    assert reg.status_code == 201
    tok_a = reg.json()
    headers_a = {"Authorization": f"Bearer {tok_a['access_token']}"}

    # Verify email
    ver = await client.post("/api/v1/auth/verify-email", json={"token": tok_a["verification_token_dev"]})
    assert ver.status_code == 200
    me = await client.get("/api/v1/auth/me", headers=headers_a)
    assert me.json()["email_verified"] is True

    # Refresh token rotation + replay blocked
    ref = await client.post("/api/v1/auth/refresh", json={"refresh_token": tok_a["refresh_token"]})
    assert ref.status_code == 200
    replay = await client.post("/api/v1/auth/refresh", json={"refresh_token": tok_a["refresh_token"]})
    assert replay.status_code == 401

    # Register User B
    reg_b = await client.post("/api/v1/auth/register", json={
        "email": "userb@example.com",
        "password": "StrongPassword456!",
        "full_name": "User B",
    })
    headers_b = {"Authorization": f"Bearer {reg_b.json()['access_token']}"}

    # User A uploads a real DOCX resume
    up = await client.post(
        "/api/v1/resumes/upload",
        headers=headers_a,
        files={"file": ("asha.docx", _make_sample_docx(), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
    )
    assert up.status_code == 201
    resume_id = up.json()["resume_id"]
    assert up.json()["skills_count"] == 4

    # Cross-tenant isolation: User B CANNOT read or delete User A's resume
    assert (await client.get(f"/api/v1/resumes/{resume_id}", headers=headers_b)).status_code == 404
    assert (await client.delete(f"/api/v1/resumes/{resume_id}", headers=headers_b)).status_code == 404

    # Mandatory AI gate blocks AI generation before key validation (HTTP 412)
    gated = await client.post(
        "/api/v1/resume/generate",
        headers=headers_a,
        json={"job_description_text": "Python FastAPI Kubernetes", "use_ai": True},
    )
    assert gated.status_code == 412
    assert gated.json()["detail"]["code"] == "AI_CONFIG_REQUIRED"

    # Deterministic generation works without AI key
    det = await client.post(
        "/api/v1/resume/generate",
        headers=headers_a,
        json={"job_description_text": "Senior Python Engineer\nRequired\nPython, FastAPI, Kubernetes", "use_ai": False},
    )
    assert det.status_code == 200
    gen_id = det.json()["generated_resume_id"]
    assert det.json()["fact_validation"]["status"] == "pass"
    assert "kubernetes" in det.json()["ats_report"]["missing_keywords"]
    assert "not an actual ATS vendor score" in det.json()["ats_report"]["disclaimer"]

    # DOCX and PDF export succeed with valid magic bytes
    docx_res = await client.post("/api/v1/resume/export", headers=headers_a, json={"generated_resume_id": gen_id, "format": "docx"})
    assert docx_res.status_code == 200
    assert docx_res.content[:2] == b"PK"

    pdf_res = await client.post("/api/v1/resume/export", headers=headers_a, json={"generated_resume_id": gen_id, "format": "pdf"})
    assert pdf_res.status_code == 200
    assert pdf_res.content[:5] == b"%PDF-"

    # Honest portal connect NEVER fakes success
    conn = await client.post("/api/v1/portals/naukri/connect", headers=headers_a)
    assert conn.status_code == 501
    assert conn.json()["detail"]["code"] == "OAUTH_UNAVAILABLE"

    # Manual job -> match -> prepare -> approval gate -> duplicate block -> submit handoff
    job_res = await client.post("/api/v1/jobs/manual", headers=headers_a, json={
        "title": "Python Backend Engineer",
        "company": "Beta Labs",
        "location": "Remote",
        "description_raw": "Required\nPython, FastAPI, PostgreSQL, Kubernetes",
        "apply_url": "https://example.com/jobs/123",
    })
    assert job_res.status_code == 201
    job_id = job_res.json()["id"]

    match_res = await client.post(f"/api/v1/jobs/{job_id}/match", headers=headers_a)
    assert match_res.status_code == 200
    assert match_res.json()["match_score"] == 75
    assert "kubernetes" in match_res.json()["missing_skills"]

    prep = await client.post("/api/v1/applications/prepare", headers=headers_a, json={
        "job_id": job_id,
        "generated_resume_id": gen_id,
        "include_cover_letter": False,
        "questions": ["Are you authorized to work remotely?"],
    })
    assert prep.status_code == 201
    app_id = prep.json()["application_id"]

    # Duplicate application blocked
    dup = await client.post("/api/v1/applications/prepare", headers=headers_a, json={"job_id": job_id})
    assert dup.status_code == 409

    # Submit BEFORE approval blocked
    unapproved = await client.post(f"/api/v1/applications/{app_id}/submit", headers=headers_a)
    assert unapproved.status_code == 409
    assert unapproved.json()["detail"]["code"] == "APPROVAL_REQUIRED"

    # Approve then submit -> truthful manual handoff status
    assert (await client.post(f"/api/v1/applications/{app_id}/approve", headers=headers_a)).status_code == 200
    sub = await client.post(f"/api/v1/applications/{app_id}/submit", headers=headers_a)
    assert sub.status_code == 200
    assert sub.json()["status"] == "requires_manual_action"
    assert sub.json()["apply_url"] == "https://example.com/jobs/123"

    # Analytics summary reflects real counts
    stats = (await client.get("/api/v1/analytics/summary", headers=headers_a)).json()
    assert stats["total_generated_resumes"] >= 1
    assert stats["total_applications"] == 1


@pytest.mark.asyncio
async def test_envelope_encryption_and_masked_ai_config(client):
    reg = await client.post("/api/v1/auth/register", json={
        "email": "cryptouser@example.com",
        "password": "CryptoPassword123!",
    })
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}
    raw_key = "sk-super-secret-value-9a2f"

    save = await client.post("/api/v1/ai/config", headers=headers, json={
        "provider": "openai",
        "model_id": "test-model",
        "api_key": raw_key,
    })
    assert save.status_code == 200
    out = save.json()
    assert out["key_fingerprint"] == "sk-...9a2f"
    assert out["is_validated"] is False  # Never claim valid before provider confirms!
    assert raw_key not in json.dumps(out)

    # DB row MUST NOT contain plaintext API key
    async with AsyncSessionLocal() as db:
        row = await db.scalar(select(AIProviderConfig).where(AIProviderConfig.id == out["id"]))
        assert row is not None
        assert raw_key not in row.encrypted_api_key

    # AAD tampering MUST fail decryption
    ct = encrypt_secret("sk-abc123456789", aad="user:u1:provider:openai:cfg:c1")
    assert decrypt_secret(ct.encrypted_value, ct.encrypted_dek, aad="user:u1:provider:openai:cfg:c1") == "sk-abc123456789"
    with pytest.raises(Exception):
        decrypt_secret(ct.encrypted_value, ct.encrypted_dek, aad="user:u2:provider:openai:cfg:c1")


@pytest.mark.asyncio
async def test_provider_adapters_and_greenhouse_mock():
    def handler(req: httpx.Request) -> httpx.Response:
        if req.url.path.endswith("/models") and req.method == "GET":
            return httpx.Response(200, json={"data": [{"id": "gpt-4o-mini"}]})
        if req.url.path.endswith("/chat/completions"):
            return httpx.Response(200, json={"choices": [{"message": {"content": "<think>ok</think>```json\n{\"ok\":true}\n```"}}]})
        if "generateContent" in req.url.path:
            return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": "{\"ok\":true}"}]}}]})
        if req.url.path.endswith("/messages"):
            return httpx.Response(200, json={"content": [{"type": "tool_use", "name": "probe", "input": {"ok": True}}]})
        return httpx.Response(404)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as mock_client:
        oa = build_adapter("openai", api_key="sk-test", model_id="gpt-4o-mini", client=mock_client)
        valid, models, _caps = await oa.validate_connection()
        assert valid is True
        assert "gpt-4o-mini" in models

        gm = build_adapter("gemini", api_key="gm-key", model_id="gemini-2.0-flash", client=mock_client)
        res_g = await gm.generate_text([{"role": "user", "content": "hi"}], tier=2)
        assert extract_json_object(res_g.text)[0] == {"ok": True}

        ant = build_adapter("anthropic", api_key="ant-key", model_id="claude-sonnet-4", client=mock_client)
        res_a = await ant.generate_text([{"role": "user", "content": "hi"}], json_schema={"type": "object"}, schema_name="probe", tier=1)
        assert json.loads(res_a.text) == {"ok": True}

    def gh_handler(_req: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={
            "jobs": [
                {"id": 101, "title": "Python Engineer", "location": {"name": "Remote"}, "content": "<p>FastAPI</p>", "absolute_url": "https://boards.greenhouse.io/acme/jobs/101"}
            ]
        })

    async with httpx.AsyncClient(transport=httpx.MockTransport(gh_handler)) as gh_client:
        found = await GreenhouseAdapter().search_jobs(query="python", board_tokens=["acme"], client=gh_client)
        assert len(found) == 1
        assert found[0].source_slug == "greenhouse"
        assert found[0].work_mode == "remote"


def test_ssrf_fact_validator_and_log_scrubber():
    for ip in ("127.0.0.1", "10.0.0.1", "169.254.169.254", "::1", "::ffff:127.0.0.1"):
        assert is_private_or_reserved_ip(ip) is True
    with pytest.raises(ValueError):
        validate_outbound_url("http://api.openai.com/v1")
    with pytest.raises(ValueError):
        validate_outbound_url("https://169.254.169.254/latest")

    # Fact validator blocks invented skills & metrics
    report = validate_factual_consistency(
        "Python FastAPI 30% latency reduction",
        {"exp_01_b01": "Reduced latency by 30% using FastAPI"},
        {
            "summary": {"text": "Built Kubernetes apps improving speed by 90%", "source_fact_ids": ["exp_01_b01"]},
            "experience": [],
            "projects": [],
        },
        ["Kubernetes"],
    )
    assert report["status"] == "blocked"
    codes = {v["code"] for v in report["violations"]}
    assert "NEW_SKILL" in codes and "NEW_METRIC" in codes

    # Log scrubber redacts secrets & emails
    scrubbed = redact_sensitive_fields(None, "info", {
        "api_key": "sk-1234567890abcdef",
        "msg": "user bob@example.com passed sk-abcdef1234567890",
    })
    assert scrubbed["api_key"] == "[REDACTED]"
    assert "bob@example.com" not in scrubbed["msg"]
    assert "sk-abcdef1234567890" not in scrubbed["msg"]

    # Reject zip path traversal in DOCX parser
    from app.services.resume_parser import parse_resume_bytes
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("../evil.txt", "bad")
    with pytest.raises(ValueError, match="ZIP_LIMIT_EXCEEDED"):
        parse_resume_bytes(buf.getvalue(), "bad.docx")
