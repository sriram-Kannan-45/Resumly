from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.adapters.providers import build_adapter
from app.ai.orchestrator import AutoApplyOrchestrator
from app.api.deps import get_current_user, require_validated_ai_config
from app.core.crypto import decrypt_secret
from app.db.session import get_db
from app.models.entities import (
    Application,
    ApplicationAnswer,
    ApplicationEvent,
    ATSReport,
    AuditLog,
    CandidateProfile,
    CandidateSkill,
    GeneratedResume,
    Job,
    JobMatch,
    JobSource,
    PortalConnection,
    User,
)
from app.portals.adapters import PORTAL_ADAPTERS
from app.schemas.dto import (
    ApplicationPrepareRequest,
    ApplicationRejectRequest,
    ApplicationStatusUpdateRequest,
    JobCreateManualRequest,
    JobSearchRequest,
)
from app.services.document_export import extract_jd_skills_deterministic

router = APIRouter(tags=["portals-jobs-applications"])
_orch = AutoApplyOrchestrator()


# --- Portals ---
@router.get("/portals")
async def list_portals(db: AsyncSession = Depends(get_db)) -> list[dict[str, Any]]:
    rows = (await db.scalars(select(JobSource).order_by(JobSource.integration_tier, JobSource.display_name))).all()
    return [
        {
            "id": s.id,
            "slug": s.slug,
            "display_name": s.display_name,
            "integration_tier": s.integration_tier,
            "capabilities": s.capabilities_json,
            "limitations": s.limitations,
            "is_enabled": s.is_enabled,
        }
        for s in rows
    ]


@router.get("/portals/connections")
async def list_portal_connections(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> list[dict[str, Any]]:
    conns = (await db.scalars(select(PortalConnection).where(PortalConnection.user_id == user.id))).all()
    return [
        {
            "id": c.id,
            "job_source_id": c.job_source_id,
            "status": c.status,
            "connected_at": c.connected_at,
            "expires_at": c.expires_at,
        }
        for c in conns
    ]


@router.post("/portals/{portal_slug}/connect")
async def connect_portal(portal_slug: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    adapter = PORTAL_ADAPTERS.get(portal_slug)
    if not adapter:
        raise HTTPException(status_code=404, detail={"code": "PORTAL_NOT_FOUND", "message": f"Unknown portal '{portal_slug}'."})
    # Never fake a portal connection!
    if not adapter.supports_auto_connect():
        raise HTTPException(
            status_code=status.HTTP_501_NOT_IMPLEMENTED,
            detail={
                "code": "OAUTH_UNAVAILABLE",
                "message": f"{adapter.display_name} does not provide an open candidate OAuth/connect API. {adapter.limitations}",
            },
        )
    raise HTTPException(status_code=501, detail={"code": "OAUTH_NOT_CONFIGURED", "message": "Partner OAuth credentials are not configured."})


@router.delete("/portals/{portal_slug}/disconnect", status_code=status.HTTP_204_NO_CONTENT)
async def disconnect_portal(portal_slug: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> None:
    src = await db.scalar(select(JobSource).where(JobSource.slug == portal_slug))
    if not src:
        raise HTTPException(status_code=404, detail={"code": "PORTAL_NOT_FOUND", "message": "Portal not found."})
    conn = await db.scalar(select(PortalConnection).where(PortalConnection.user_id == user.id, PortalConnection.job_source_id == src.id))
    if conn:
        await db.delete(conn)
        await db.commit()


# --- Jobs ---
@router.post("/jobs/manual", status_code=status.HTTP_201_CREATED)
async def create_manual_job(body: JobCreateManualRequest, db: AsyncSession = Depends(get_db), _user: User = Depends(get_current_user)) -> dict[str, Any]:
    src = await db.scalar(select(JobSource).where(JobSource.slug == body.source_slug))
    if not src:
        src = await db.scalar(select(JobSource).where(JobSource.slug == "company_career"))
    if not src:
        raise HTTPException(status_code=400, detail={"code": "SOURCE_NOT_FOUND", "message": "Job source missing."})
    import hashlib
    dedup = hashlib.sha256(f"{body.company.lower()}|{body.title.lower()}|{body.location.lower()}".encode()).hexdigest()
    job = Job(
        job_source_id=src.id,
        external_id=f"manual:{uuid.uuid4().hex[:12]}",
        dedup_hash=dedup,
        title=body.title,
        company=body.company,
        location=body.location,
        employment_type=body.employment_type,
        seniority=body.seniority,
        description_raw=body.description_raw,
        apply_url=body.apply_url,
    )
    db.add(job)
    await db.commit()
    return {"id": job.id, "title": job.title, "company": job.company, "source": src.slug}


@router.post("/jobs/search")
async def search_jobs(body: JobSearchRequest, _user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    target_slugs = body.portal_slugs or list(body.board_tokens.keys())
    newly_fetched = 0
    for slug in target_slugs:
        adapter = PORTAL_ADAPTERS.get(slug)
        src = await db.scalar(select(JobSource).where(JobSource.slug == slug))
        if not adapter or not src or not adapter.capabilities.job_discovery:
            continue
        tokens = body.board_tokens.get(slug, [])
        if not tokens:
            continue
        items = await adapter.search_jobs(query=body.query, location=body.location, board_tokens=tokens)
        for item in items:
            exists = await db.scalar(select(Job).where(Job.job_source_id == src.id, Job.external_id == item.external_id))
            if exists:
                continue
            dup = await db.scalar(select(Job).where(Job.dedup_hash == item.dedup_hash))
            if dup:
                continue
            db.add(Job(
                job_source_id=src.id,
                external_id=item.external_id,
                dedup_hash=item.dedup_hash,
                title=item.title,
                company=item.company,
                location=item.location,
                work_mode=item.work_mode,
                employment_type=item.employment_type,
                seniority=item.seniority,
                description_raw=item.description_raw,
                apply_url=item.apply_url,
            ))
            newly_fetched += 1
    if newly_fetched:
        await db.commit()

    stmt = select(Job).order_by(Job.fetched_at.desc())
    if body.query:
        like = f"%{body.query.strip()}%"
        stmt = stmt.where((Job.title.ilike(like)) | (Job.company.ilike(like)) | (Job.description_raw.ilike(like)))
    if body.location:
        stmt = stmt.where(Job.location.ilike(f"%{body.location.strip()}%"))
    if body.work_mode:
        stmt = stmt.where(Job.work_mode == body.work_mode)
    if body.employment_type:
        stmt = stmt.where(Job.employment_type == body.employment_type)
    if body.seniority:
        stmt = stmt.where(Job.seniority == body.seniority)

    rows = (await db.scalars(stmt.limit(100))).all()
    return {
        "newly_fetched": newly_fetched,
        "jobs": [
            {
                "id": j.id,
                "title": j.title,
                "company": j.company,
                "location": j.location,
                "work_mode": j.work_mode,
                "employment_type": j.employment_type,
                "seniority": j.seniority,
                "apply_url": j.apply_url,
                "description_preview": j.description_raw[:240],
            }
            for j in rows
        ],
    }


@router.get("/jobs")
async def list_jobs(q: str = Query(default=""), _user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> list[dict[str, Any]]:
    stmt = select(Job).order_by(Job.fetched_at.desc()).limit(100)
    if q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where((Job.title.ilike(like)) | (Job.company.ilike(like)))
    rows = (await db.scalars(stmt)).all()
    return [
        {
            "id": j.id,
            "title": j.title,
            "company": j.company,
            "location": j.location,
            "work_mode": j.work_mode,
            "employment_type": j.employment_type,
            "apply_url": j.apply_url,
            "description_preview": j.description_raw[:240],
        }
        for j in rows
    ]


@router.get("/jobs/{job_id}")
async def get_job(job_id: str, _user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    job = await db.scalar(select(Job).where(Job.id == job_id))
    if not job:
        raise HTTPException(status_code=404, detail={"code": "JOB_NOT_FOUND", "message": "Job not found."})
    return {
        "id": job.id,
        "title": job.title,
        "company": job.company,
        "location": job.location,
        "work_mode": job.work_mode,
        "employment_type": job.employment_type,
        "seniority": job.seniority,
        "description_raw": job.description_raw,
        "apply_url": job.apply_url,
    }


@router.post("/jobs/{job_id}/match")
async def match_job(
    job_id: str,
    use_ai: bool = Query(default=False),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    job = await db.scalar(select(Job).where(Job.id == job_id))
    if not job:
        raise HTTPException(status_code=404, detail={"code": "JOB_NOT_FOUND", "message": "Job not found."})
    prof = await db.scalar(select(CandidateProfile).where(CandidateProfile.user_id == user.id, CandidateProfile.is_active.is_(True)))
    if not prof:
        raise HTTPException(status_code=404, detail={"code": "PROFILE_NOT_FOUND", "message": "Upload a resume first."})

    adapter = None
    if use_ai:
        cfg = await require_validated_ai_config(user=user, db=db)
        key = decrypt_secret(cfg.encrypted_api_key, cfg.encrypted_dek, aad=f"user:{user.id}:provider:{cfg.provider}:cfg:{cfg.id}", kms_key_id=cfg.kms_key_id)
        adapter = build_adapter(cfg.provider, api_key=key, model_id=cfg.model_id, base_url_override=cfg.base_url_override)

    skills = (await db.scalars(select(CandidateSkill).where(CandidateSkill.candidate_profile_id == prof.id, CandidateSkill.user_id == user.id))).all()
    corpus = "\n".join([prof.summary_text, *[s.name for s in skills]])
    req, pref = extract_jd_skills_deterministic(job.description_raw)
    result = await _orch.job_matching_agent.match(
        candidate_corpus=corpus,
        required_skills=req,
        preferred_skills=pref,
        adapter=adapter,
    )

    existing = await db.scalar(select(JobMatch).where(JobMatch.user_id == user.id, JobMatch.candidate_profile_id == prof.id, JobMatch.job_id == job.id))
    if existing:
        existing.match_score = result["match_score"]
        existing.deterministic_score = result["deterministic_score"]
        existing.matched_skills_json = result["matched_skills"]
        existing.missing_skills_json = result["missing_skills"]
        existing.explanation = result["explanation"]
        existing.ai_model_used = result["ai_model_used"]
    else:
        db.add(JobMatch(
            user_id=user.id,
            candidate_profile_id=prof.id,
            job_id=job.id,
            match_score=result["match_score"],
            deterministic_score=result["deterministic_score"],
            matched_skills_json=result["matched_skills"],
            missing_skills_json=result["missing_skills"],
            experience_alignment=result["experience_alignment"],
            explanation=result["explanation"],
            ai_model_used=result["ai_model_used"],
        ))
    await db.commit()
    return {"job_id": job.id, **result}


# --- Applications & Approval Workflow ---
@router.post("/applications/prepare", status_code=status.HTTP_201_CREATED)
async def prepare_application(
    body: ApplicationPrepareRequest,
    use_ai: bool = Query(default=False),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    job = await db.scalar(select(Job).where(Job.id == body.job_id))
    if not job:
        raise HTTPException(status_code=404, detail={"code": "JOB_NOT_FOUND", "message": "Job not found."})

    dup = await db.scalar(select(Application).where(Application.user_id == user.id, Application.job_id == job.id))
    if dup:
        raise HTTPException(status_code=409, detail={"code": "DUPLICATE_APPLICATION", "message": "An application draft already exists for this job.", "application_id": dup.id})

    adapter = None
    if use_ai:
        cfg = await require_validated_ai_config(user=user, db=db)
        key = decrypt_secret(cfg.encrypted_api_key, cfg.encrypted_dek, aad=f"user:{user.id}:provider:{cfg.provider}:cfg:{cfg.id}", kms_key_id=cfg.kms_key_id)
        adapter = build_adapter(cfg.provider, api_key=key, model_id=cfg.model_id, base_url_override=cfg.base_url_override)

    prof = await db.scalar(select(CandidateProfile).where(CandidateProfile.user_id == user.id, CandidateProfile.is_active.is_(True)))
    fact_map: dict[str, str] = {}
    if prof:
        if prof.summary_text:
            fact_map["sum_001"] = prof.summary_text
        skills = (await db.scalars(select(CandidateSkill).where(CandidateSkill.candidate_profile_id == prof.id))).all()
        for s in skills:
            fact_map[s.id] = s.name

    cover_letter, answers = await _orch.prep_agent.prepare(
        adapter=adapter,
        job_title=job.title,
        company=job.company,
        fact_map=fact_map,
        questions=body.questions,
        include_cover_letter=body.include_cover_letter,
    )

    gen_resume = None
    fact_val: dict[str, Any] = {"status": "pass", "violations": []}
    if body.generated_resume_id:
        gen_resume = await db.scalar(select(GeneratedResume).where(GeneratedResume.id == body.generated_resume_id, GeneratedResume.user_id == user.id))
        if gen_resume:
            fact_val = gen_resume.fact_validation_json

    review = _orch.review_agent.review(fact_validation=fact_val, answers=answers)
    app_row = Application(
        user_id=user.id,
        job_id=job.id,
        job_source_id=job.job_source_id,
        generated_resume_id=gen_resume.id if gen_resume else None,
        status=review["next_status"],
        cover_letter_text=cover_letter,
        idempotency_key=f"app_{user.id[:8]}_{job.id[:8]}_{uuid.uuid4().hex[:8]}",
    )
    db.add(app_row)
    await db.flush()

    for ans in answers:
        db.add(ApplicationAnswer(
            application_id=app_row.id,
            user_id=user.id,
            question_text=ans["question_text"],
            drafted_answer=ans["drafted_answer"],
            source_fact_ids_json=ans["source_fact_ids"],
            is_missing_info=ans["is_missing_info"],
        ))
    db.add(ApplicationEvent(application_id=app_row.id, user_id=user.id, from_status=None, to_status=app_row.status, actor="system", detail_json={"review": review["summary"]}))
    await db.commit()

    return {
        "application_id": app_row.id,
        "status": app_row.status,
        "cover_letter": cover_letter,
        "answers": answers,
        "review": review,
        "apply_url": job.apply_url,
    }


@router.get("/applications")
async def list_applications(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> list[dict[str, Any]]:
    rows = (await db.scalars(select(Application).where(Application.user_id == user.id).order_by(Application.updated_at.desc()))).all()
    out: list[dict[str, Any]] = []
    for a in rows:
        job = await db.scalar(select(Job).where(Job.id == a.job_id))
        out.append({
            "id": a.id,
            "job_id": a.job_id,
            "job_title": job.title if job else "",
            "company": job.company if job else "",
            "apply_url": job.apply_url if job else "",
            "status": a.status,
            "submitted_at": a.submitted_at,
            "follow_up_date": a.follow_up_date,
            "notes": a.notes,
            "updated_at": a.updated_at,
        })
    return out


@router.get("/applications/{application_id}")
async def get_application(application_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    a = await db.scalar(select(Application).where(Application.id == application_id, Application.user_id == user.id))
    if not a:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Application not found."})
    job = await db.scalar(select(Job).where(Job.id == a.job_id))
    answers = (await db.scalars(select(ApplicationAnswer).where(ApplicationAnswer.application_id == a.id, ApplicationAnswer.user_id == user.id))).all()
    events = (await db.scalars(select(ApplicationEvent).where(ApplicationEvent.application_id == a.id, ApplicationEvent.user_id == user.id).order_by(ApplicationEvent.created_at.asc()))).all()
    return {
        "id": a.id,
        "status": a.status,
        "job_title": job.title if job else "",
        "company": job.company if job else "",
        "apply_url": job.apply_url if job else "",
        "cover_letter_text": a.cover_letter_text,
        "notes": a.notes,
        "answers": [
            {"id": ans.id, "question_text": ans.question_text, "drafted_answer": ans.drafted_answer, "user_final_answer": ans.user_final_answer, "is_missing_info": ans.is_missing_info}
            for ans in answers
        ],
        "events": [
            {"from_status": ev.from_status, "to_status": ev.to_status, "actor": ev.actor, "detail": ev.detail_json, "created_at": ev.created_at}
            for ev in events
        ],
    }


@router.post("/applications/{application_id}/approve")
async def approve_application(application_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> dict[str, str]:
    a = await db.scalar(select(Application).where(Application.id == application_id, Application.user_id == user.id))
    if not a:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Application not found."})
    if a.status == "submitted":
        return {"id": a.id, "status": "submitted"}
    prev = a.status
    a.status = "approved"
    db.add(ApplicationEvent(application_id=a.id, user_id=user.id, from_status=prev, to_status="approved", actor="user"))
    db.add(AuditLog(user_id=user.id, event_type="application.approved", resource_type="application", resource_id=a.id))
    await db.commit()
    return {"id": a.id, "status": "approved"}


@router.post("/applications/{application_id}/reject")
async def reject_application(application_id: str, body: ApplicationRejectRequest, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> dict[str, str]:
    a = await db.scalar(select(Application).where(Application.id == application_id, Application.user_id == user.id))
    if not a:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Application not found."})
    prev = a.status
    a.status = "rejected_by_user"
    db.add(ApplicationEvent(application_id=a.id, user_id=user.id, from_status=prev, to_status="rejected_by_user", actor="user", detail_json={"reason": body.reason[:200]}))
    await db.commit()
    return {"id": a.id, "status": "rejected_by_user"}


@router.post("/applications/{application_id}/submit")
async def submit_application(application_id: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    a = await db.scalar(select(Application).where(Application.id == application_id, Application.user_id == user.id))
    if not a:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Application not found."})
    if a.status == "submitted":
        raise HTTPException(status_code=409, detail={"code": "ALREADY_SUBMITTED", "message": "Application has already been submitted."})
    if a.status != "approved":
        raise HTTPException(
            status_code=409,
            detail={"code": "APPROVAL_REQUIRED", "message": "Explicit user approval is required before submitting an application."},
        )

    src = await db.scalar(select(JobSource).where(JobSource.id == a.job_source_id))
    job = await db.scalar(select(Job).where(Job.id == a.job_id))
    adapter = PORTAL_ADAPTERS.get(src.slug) if src else None

    if not adapter or not adapter.supports_auto_submit():
        prev = a.status
        a.status = "requires_manual_action"
        db.add(ApplicationEvent(
            application_id=a.id,
            user_id=user.id,
            from_status=prev,
            to_status="requires_manual_action",
            actor="system",
            detail_json={"reason": "Portal does not expose an authorized candidate auto-submit API."},
        ))
        await db.commit()
        return {
            "id": a.id,
            "status": "requires_manual_action",
            "apply_url": job.apply_url if job else "",
            "message": "Automated submission is not supported by this portal. Please complete submission on the official application page.",
        }

    # Reserved path for future partner-approved API adapters
    a.status = "submission_failed"
    await db.commit()
    raise HTTPException(status_code=501, detail={"code": "SUBMIT_ADAPTER_NOT_CONFIGURED", "message": "Partner submission adapter is not configured."})


@router.patch("/applications/{application_id}/status")
async def update_application_status(
    application_id: str,
    body: ApplicationStatusUpdateRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    a = await db.scalar(select(Application).where(Application.id == application_id, Application.user_id == user.id))
    if not a:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Application not found."})
    prev = a.status
    a.status = body.status
    if body.notes is not None:
        a.notes = body.notes
    if body.follow_up_date is not None:
        a.follow_up_date = body.follow_up_date
    if body.status == "submitted" and a.submitted_at is None:
        a.submitted_at = datetime.now(timezone.utc)
    db.add(ApplicationEvent(application_id=a.id, user_id=user.id, from_status=prev, to_status=body.status, actor="user"))
    await db.commit()
    return {"id": a.id, "status": a.status}


# --- Analytics ---
@router.get("/analytics/summary")
async def analytics_summary(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    total_resumes = int(await db.scalar(select(func.count(GeneratedResume.id)).where(GeneratedResume.user_id == user.id)) or 0)
    avg_ats = await db.scalar(select(func.avg(ATSReport.overall_score)).where(ATSReport.user_id == user.id))
    apps = (await db.scalars(select(Application).where(Application.user_id == user.id))).all()
    by_status: dict[str, int] = {}
    for a in apps:
        by_status[a.status] = by_status.get(a.status, 0) + 1
    avg_match = await db.scalar(select(func.avg(JobMatch.match_score)).where(JobMatch.user_id == user.id))
    return {
        "total_generated_resumes": total_resumes,
        "total_applications": len(apps),
        "applications_by_status": by_status,
        "avg_estimated_ats_score": round(float(avg_ats), 1) if avg_ats is not None else None,
        "avg_job_match_score": round(float(avg_match), 1) if avg_match is not None else None,
    }
