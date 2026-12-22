from __future__ import annotations

import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.adapters.providers import build_adapter
from app.ai.fact_validator import validate_factual_consistency
from app.ai.orchestrator import AutoApplyOrchestrator
from app.api.deps import get_current_user, require_validated_ai_config
from app.core.config import get_settings
from app.core.crypto import decrypt_secret
from app.db.session import get_db
from app.models.entities import (
    AIProviderConfig,
    ATSReport,
    AuditLog,
    CandidateProfile,
    CandidateSkill,
    Certification,
    Education,
    Experience,
    GeneratedResume,
    Job,
    JobRequirement,
    Project,
    Resume,
    User,
)
from app.schemas.dto import (
    ProfileUpdateRequest,
    ResumeExportRequest,
    ResumeGenerateRequest,
    ResumeValidateRequest,
    SkillIn,
)
from app.services.document_export import (
    extract_jd_skills_deterministic,
    render_resume_docx,
    render_resume_pdf,
)
from app.services.resume_parser import parse_resume_bytes

router = APIRouter(tags=["resumes"])
_orch = AutoApplyOrchestrator()


async def _load_candidate_bundle(db: AsyncSession, user_id: str, resume_id: str | None = None) -> tuple[CandidateProfile, str, dict[str, str], dict[str, Any]]:
    stmt = select(CandidateProfile).where(CandidateProfile.user_id == user_id, CandidateProfile.is_active.is_(True))
    if resume_id:
        stmt = select(CandidateProfile).where(CandidateProfile.user_id == user_id, CandidateProfile.source_resume_id == resume_id)
    prof = await db.scalar(stmt)
    if not prof:
        raise HTTPException(status_code=404, detail={"code": "PROFILE_NOT_FOUND", "message": "Upload a resume first to create a candidate profile."})

    skills = (await db.scalars(select(CandidateSkill).where(CandidateSkill.candidate_profile_id == prof.id, CandidateSkill.user_id == user_id))).all()
    edus = (await db.scalars(select(Education).where(Education.candidate_profile_id == prof.id, Education.user_id == user_id))).all()
    exps = (await db.scalars(select(Experience).where(Experience.candidate_profile_id == prof.id, Experience.user_id == user_id))).all()
    projs = (await db.scalars(select(Project).where(Project.candidate_profile_id == prof.id, Project.user_id == user_id))).all()
    certs = (await db.scalars(select(Certification).where(Certification.candidate_profile_id == prof.id, Certification.user_id == user_id))).all()

    fact_map: dict[str, str] = {}
    if prof.summary_text:
        fact_map["sum_001"] = prof.summary_text
    for s in skills:
        fact_map[s.id] = s.name
    for e in exps:
        fact_map[e.id] = f"{e.title} {e.company} {e.start_date_raw or ''} {e.end_date_raw or ''}"
        for b in e.bullets_json or []:
            fact_map[str(b.get("fact_id"))] = str(b.get("raw_text", ""))
    for p in projs:
        fact_map[p.id] = p.name
        for b in p.bullets_json or []:
            fact_map[str(b.get("fact_id"))] = str(b.get("raw_text", ""))
    for ed in edus:
        fact_map[ed.id] = f"{ed.degree} {ed.institution} {ed.end_date_raw or ''}"
    for c in certs:
        fact_map[c.id] = f"{c.name} {c.issuer or ''} {c.date_raw or ''}"

    src_resume = await db.scalar(select(Resume).where(Resume.id == prof.source_resume_id, Resume.user_id == user_id)) if prof.source_resume_id else None
    corpus = "\n".join([src_resume.raw_text if src_resume else "", *fact_map.values()])

    bundle = {
        "skills": [{"fact_id": s.id, "name": s.name, "provenance": s.provenance} for s in skills],
        "education": [{"id": ed.id, "institution": ed.institution, "degree": ed.degree, "end_date_raw": ed.end_date_raw} for ed in edus],
        "experience": [
            {
                "id": e.id,
                "company": e.company,
                "title": e.title,
                "location": e.location,
                "start_date_raw": e.start_date_raw,
                "end_date_raw": e.end_date_raw,
                "bullets": e.bullets_json or [],
            }
            for e in exps
        ],
        "projects": [
            {"id": p.id, "name": p.name, "technologies": p.technologies_json or [], "bullets": p.bullets_json or []}
            for p in projs
        ],
        "certifications": [{"id": c.id, "name": c.name, "issuer": c.issuer, "date_raw": c.date_raw} for c in certs],
        "contact": {"full_name": prof.full_name, "email": prof.email, "phone": prof.phone, "location": prof.location},
        "extraction_confidence": src_resume.extraction_confidence if src_resume else 1.0,
        "warnings": src_resume.warnings_json if src_resume else [],
    }
    return prof, corpus, fact_map, bundle


@router.post("/resumes/upload", status_code=status.HTTP_201_CREATED)
async def upload_resume(
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    raw_bytes = await file.read()
    filename = file.filename or "resume.pdf"
    try:
        parsed = parse_resume_bytes(raw_bytes, filename)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail={"code": "RESUME_PARSE_ERROR", "message": str(exc)})

    settings = get_settings()
    user_dir = settings.storage_dir / user.id
    user_dir.mkdir(parents=True, exist_ok=True)
    storage_key = str(user_dir / f"{uuid.uuid4()}_{Path(filename).name}")
    Path(storage_key).write_bytes(raw_bytes)

    resume = Resume(
        user_id=user.id,
        label=Path(filename).stem[:160],
        file_name=Path(filename).name[:255],
        mime_type=file.content_type or "application/octet-stream",
        byte_size=len(raw_bytes),
        sha256=parsed.sha256,
        storage_key=storage_key,
        raw_text=parsed.raw_text,
        extraction_confidence=parsed.extraction_confidence,
        is_master=True,
        warnings_json=parsed.warnings,
    )
    db.add(resume)
    await db.flush()

    priors = (await db.scalars(select(CandidateProfile).where(CandidateProfile.user_id == user.id, CandidateProfile.is_active.is_(True)))).all()
    for p in priors:
        p.is_active = False

    prof = CandidateProfile(
        user_id=user.id,
        source_resume_id=resume.id,
        version_num=len(priors) + 1,
        full_name=parsed.full_name,
        email=parsed.email,
        phone=parsed.phone,
        summary_text=parsed.summary_text,
        is_active=True,
    )
    db.add(prof)
    await db.flush()

    for idx, sk in enumerate(parsed.skills):
        db.add(CandidateSkill(candidate_profile_id=prof.id, user_id=user.id, name=sk, normalized_name=sk.lower(), source_span=f"skills:{idx+1}"))
    for ed in parsed.education:
        db.add(Education(candidate_profile_id=prof.id, user_id=user.id, institution=ed["institution"], degree=ed["degree"], end_date_raw=ed.get("end_date_raw")))
    for e in parsed.experience:
        db.add(Experience(
            candidate_profile_id=prof.id,
            user_id=user.id,
            company=e["company"],
            title=e.get("title", ""),
            start_date_raw=e.get("start_date_raw"),
            end_date_raw=e.get("end_date_raw"),
            is_current=bool(e.get("is_current")),
            bullets_json=e.get("bullets", []),
        ))
    for prj in parsed.projects:
        db.add(Project(candidate_profile_id=prof.id, user_id=user.id, name=prj["name"], technologies_json=prj.get("technologies", []), bullets_json=prj.get("bullets", [])))
    for c in parsed.certifications:
        db.add(Certification(candidate_profile_id=prof.id, user_id=user.id, name=c["name"], date_raw=c.get("date_raw")))

    db.add(AuditLog(user_id=user.id, event_type="resume.uploaded", resource_type="resume", resource_id=resume.id, metadata_json={"bytes": len(raw_bytes)}))
    await db.commit()

    return {
        "resume_id": resume.id,
        "candidate_profile_id": prof.id,
        "file_name": resume.file_name,
        "extraction_confidence": resume.extraction_confidence,
        "warnings": resume.warnings_json,
        "skills_count": len(parsed.skills),
        "experience_count": len(parsed.experience),
    }


@router.get("/resumes")
async def list_resumes(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> list[dict[str, Any]]:
    rows = (await db.scalars(select(Resume).where(Resume.user_id == user.id).order_by(Resume.created_at.desc()))).all()
    return [
        {
            "id": r.id,
            "label": r.label,
            "file_name": r.file_name,
            "byte_size": r.byte_size,
            "extraction_confidence": r.extraction_confidence,
            "warnings": r.warnings_json,
            "is_master": r.is_master,
            "created_at": r.created_at,
        }
        for r in rows
    ]


@router.get("/resumes/{resume_id}")
async def get_resume(resume_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    r = await db.scalar(select(Resume).where(Resume.id == resume_id, Resume.user_id == user.id))
    if not r:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Resume not found."})
    return {
        "id": r.id,
        "label": r.label,
        "file_name": r.file_name,
        "extraction_confidence": r.extraction_confidence,
        "warnings": r.warnings_json,
        "raw_text": r.raw_text,
        "created_at": r.created_at,
    }


@router.put("/resumes/{resume_id}")
async def update_resume_label(resume_id: str, body: dict[str, str], user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    r = await db.scalar(select(Resume).where(Resume.id == resume_id, Resume.user_id == user.id))
    if not r:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Resume not found."})
    if "label" in body:
        r.label = str(body["label"]).strip()[:160] or r.label
    await db.commit()
    return {"id": r.id, "label": r.label}


@router.delete("/resumes/{resume_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_resume(resume_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> None:
    r = await db.scalar(select(Resume).where(Resume.id == resume_id, Resume.user_id == user.id))
    if not r:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Resume not found."})
    try:
        p = Path(r.storage_key)
        if p.exists():
            p.unlink()
    except OSError:
        pass
    await db.delete(r)
    await db.commit()


@router.get("/profile")
async def get_profile(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    prof, _corpus, _fm, bundle = await _load_candidate_bundle(db, user.id)
    return {
        "id": prof.id,
        "version_num": prof.version_num,
        "summary_text": prof.summary_text,
        **bundle,
    }


@router.put("/profile")
async def update_profile(body: ProfileUpdateRequest, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    prof = await db.scalar(select(CandidateProfile).where(CandidateProfile.user_id == user.id, CandidateProfile.is_active.is_(True)))
    if not prof:
        raise HTTPException(status_code=404, detail={"code": "PROFILE_NOT_FOUND", "message": "No active candidate profile."})
    for field in ("full_name", "email", "phone", "location", "summary_text"):
        val = getattr(body, field)
        if val is not None:
            setattr(prof, field, val)
    prof.verified_by_user_at = datetime.now(timezone.utc)
    await db.commit()
    return {"id": prof.id, "updated": True}


@router.post("/profile/skills", status_code=status.HTTP_201_CREATED)
async def add_verified_skill(body: SkillIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    prof = await db.scalar(select(CandidateProfile).where(CandidateProfile.user_id == user.id, CandidateProfile.is_active.is_(True)))
    if not prof:
        raise HTTPException(status_code=404, detail={"code": "PROFILE_NOT_FOUND", "message": "No active candidate profile."})
    norm = body.name.strip().lower()
    existing = await db.scalar(select(CandidateSkill).where(CandidateSkill.candidate_profile_id == prof.id, CandidateSkill.normalized_name == norm))
    if existing:
        return {"id": existing.id, "name": existing.name, "provenance": existing.provenance}
    sk = CandidateSkill(
        candidate_profile_id=prof.id,
        user_id=user.id,
        name=body.name.strip(),
        normalized_name=norm,
        category=body.category,
        provenance="user_verified",
        source_span="user_input",
    )
    db.add(sk)
    await db.commit()
    return {"id": sk.id, "name": sk.name, "provenance": sk.provenance}


@router.post("/resume/generate")
async def generate_resume(
    body: ResumeGenerateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    adapter = None
    ai_provider, ai_model = "deterministic", "deterministic"
    if body.use_ai:
        cfg = await require_validated_ai_config(user=user, db=db)
        key = decrypt_secret(cfg.encrypted_api_key, cfg.encrypted_dek, aad=f"user:{user.id}:provider:{cfg.provider}:cfg:{cfg.id}", kms_key_id=cfg.kms_key_id)
        adapter = build_adapter(cfg.provider, api_key=key, model_id=cfg.model_id, base_url_override=cfg.base_url_override)
        ai_provider, ai_model = cfg.provider, cfg.model_id

    prof, corpus, fact_map, bundle = await _load_candidate_bundle(db, user.id, body.resume_id)

    jd_text = body.job_description_text or ""
    target_title = body.target_title
    target_company = body.target_company
    if body.job_id:
        job = await db.scalar(select(Job).where(Job.id == body.job_id))
        if not job:
            raise HTTPException(status_code=404, detail={"code": "JOB_NOT_FOUND", "message": "Job not found."})
        jd_text = job.description_raw
        target_title = job.title
        target_company = job.company
        reqs = (await db.scalars(select(JobRequirement).where(JobRequirement.job_id == job.id))).all()
        req_skills = [r.term for r in reqs if r.requirement_type == "required"]
        pref_skills = [r.term for r in reqs if r.requirement_type == "preferred"]
        if not req_skills and not pref_skills:
            req_skills, pref_skills = extract_jd_skills_deterministic(jd_text)
    else:
        analysis = await _orch.job_analysis_agent.analyze(adapter, jd_text)
        req_skills, pref_skills = analysis["required_skills"], analysis["preferred_skills"]

    customized, fact_report, ats_report, reverted = await _orch.customization_agent.customize(
        adapter=adapter,
        candidate_corpus=corpus,
        fact_map=fact_map,
        skills=bundle["skills"],
        summary_text=prof.summary_text,
        experience=bundle["experience"],
        projects=bundle["projects"],
        education=bundle["education"],
        certifications=bundle["certifications"],
        required_skills=req_skills,
        preferred_skills=pref_skills,
        target_title=target_title,
        contact=bundle["contact"],
        extraction_confidence=bundle["extraction_confidence"],
        warnings=bundle["warnings"],
    )

    gen = GeneratedResume(
        user_id=user.id,
        source_resume_id=prof.source_resume_id,
        candidate_profile_id=prof.id,
        job_id=body.job_id,
        target_title=target_title,
        target_company=target_company,
        template_id=body.template_id,
        ai_provider=ai_provider,
        ai_model=ai_model,
        content_json=customized,
        fact_validation_json=fact_report,
        reverted_paths_json=reverted,
    )
    db.add(gen)
    await db.flush()

    ats = ATSReport(
        user_id=user.id,
        generated_resume_id=gen.id,
        overall_score=ats_report["overall_score"],
        keyword_score=ats_report["keyword_score"],
        skills_score=ats_report["skills_score"],
        structure_score=ats_report["structure_score"],
        readability_score=ats_report["readability_score"],
        completeness_score=ats_report["completeness_score"],
        matched_keywords_json=ats_report["matched_keywords"],
        missing_keywords_json=ats_report["missing_keywords"],
        findings_json=ats_report["findings"],
    )
    db.add(ats)
    await db.commit()

    return {
        "generated_resume_id": gen.id,
        "target_title": gen.target_title,
        "target_company": gen.target_company,
        "ai_provider": ai_provider,
        "ai_model": ai_model,
        "customized": customized,
        "fact_validation": fact_report,
        "reverted_paths": reverted,
        "ats_report": ats_report,
    }


@router.post("/resume/validate")
async def validate_resume(body: ResumeValidateRequest, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    gen = await db.scalar(select(GeneratedResume).where(GeneratedResume.id == body.generated_resume_id, GeneratedResume.user_id == user.id))
    if not gen:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Generated resume not found."})
    _prof, corpus, fact_map, _bundle = await _load_candidate_bundle(db, user.id, gen.source_resume_id)
    report = validate_factual_consistency(corpus, fact_map, gen.user_edited_json or gen.content_json)
    gen.fact_validation_json = report
    await db.commit()
    return report


@router.post("/resume/export")
async def export_resume(body: ResumeExportRequest, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> Response:
    gen = await db.scalar(select(GeneratedResume).where(GeneratedResume.id == body.generated_resume_id, GeneratedResume.user_id == user.id))
    if not gen:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Generated resume not found."})
    prof = await db.scalar(select(CandidateProfile).where(CandidateProfile.id == gen.candidate_profile_id, CandidateProfile.user_id == user.id))
    contact = {
        "full_name": prof.full_name if prof else "",
        "email": prof.email if prof else None,
        "phone": prof.phone if prof else None,
        "location": prof.location if prof else None,
    }
    content = gen.user_edited_json or gen.content_json
    if body.format == "docx":
        payload = render_resume_docx(content, contact)
        media = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        ext = "docx"
    else:
        payload = render_resume_pdf(content, contact)
        media = "application/pdf"
        ext = "pdf"

    return Response(
        content=payload,
        media_type=media,
        headers={"Content-Disposition": f'attachment; filename="resume_{gen.id[:8]}.{ext}"'},
    )
