from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, EmailStr, Field

APPLICATION_STATUSES = (
    "discovered",
    "analyzed",
    "resume_generated",
    "ready_for_review",
    "awaiting_approval",
    "approved",
    "submitted",
    "submission_failed",
    "requires_manual_action",
    "rejected_by_user",
)


# --- Auth ---
class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    full_name: str = Field(default="", max_length=160)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)
    device_label: str = Field(default="Desktop/Mobile Client", max_length=120)


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int
    verification_token_dev: str | None = None


class RefreshRequest(BaseModel):
    refresh_token: str


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str = Field(min_length=8, max_length=128)


class VerifyEmailRequest(BaseModel):
    token: str


class UserOut(BaseModel):
    id: str
    email: str
    full_name: str
    role: str
    email_verified: bool


# --- AI Config (masked only — never exposes plaintext API key!) ---
class ProviderInfo(BaseModel):
    id: str
    label: str
    requires_base_url: bool
    supports_model_listing: bool
    notes: str


class AIConfigSaveRequest(BaseModel):
    provider: Literal["openai", "gemini", "anthropic", "groq", "custom"]
    model_id: str = Field(min_length=1, max_length=160)
    api_key: str = Field(min_length=4, max_length=512)
    base_url_override: str | None = Field(default=None, max_length=400)


class AIConfigOut(BaseModel):
    id: str
    provider: str
    model_id: str
    base_url_override: str | None
    key_fingerprint: str
    is_validated: bool
    validated_at: datetime | None
    capabilities: dict[str, Any]
    is_active: bool


class AIValidateRequest(BaseModel):
    provider: Literal["openai", "gemini", "anthropic", "groq", "custom"] | None = None
    model_id: str | None = None
    api_key: str | None = None
    base_url_override: str | None = None


class AIValidateResponse(BaseModel):
    valid: bool
    provider: str
    model_id: str
    available_models: list[str]
    capabilities: dict[str, Any]
    message: str


# --- Resumes & Candidate Profile ---
class SkillIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    category: str | None = "user_verified"


class ProfileUpdateRequest(BaseModel):
    full_name: str | None = None
    email: str | None = None
    phone: str | None = None
    location: str | None = None
    summary_text: str | None = None


class ResumeGenerateRequest(BaseModel):
    resume_id: str | None = None
    job_id: str | None = None
    job_description_text: str | None = None
    target_title: str = "Target Role"
    target_company: str = ""
    template_id: str = "modern-emerald"
    use_ai: bool = True


class ResumeValidateRequest(BaseModel):
    generated_resume_id: str


class ResumeExportRequest(BaseModel):
    generated_resume_id: str
    format: Literal["docx", "pdf"] = "docx"
    template_id: str = "modern-emerald"


# --- Jobs & Portals ---
class JobSearchRequest(BaseModel):
    query: str = ""
    location: str = ""
    work_mode: str = ""
    employment_type: str = ""
    seniority: str = ""
    portal_slugs: list[str] = Field(default_factory=list)
    board_tokens: dict[str, list[str]] = Field(default_factory=dict)  # e.g. {"greenhouse": ["stripe"]}


class JobCreateManualRequest(BaseModel):
    title: str = Field(min_length=2, max_length=240)
    company: str = Field(min_length=1, max_length=200)
    location: str = ""
    employment_type: str = "full_time"
    seniority: str = "unspecified"
    description_raw: str = Field(min_length=10)
    apply_url: str = ""
    source_slug: str = "company_career"


# --- Applications ---
class ApplicationPrepareRequest(BaseModel):
    job_id: str
    generated_resume_id: str | None = None
    include_cover_letter: bool = True
    questions: list[str] = Field(default_factory=list)


class ApplicationStatusUpdateRequest(BaseModel):
    status: Literal[
        "discovered",
        "analyzed",
        "resume_generated",
        "ready_for_review",
        "awaiting_approval",
        "approved",
        "submitted",
        "submission_failed",
        "requires_manual_action",
        "rejected_by_user",
    ]
    notes: str | None = None
    follow_up_date: datetime | None = None


class ApplicationRejectRequest(BaseModel):
    reason: str = ""
