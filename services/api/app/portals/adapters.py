from __future__ import annotations

import hashlib
import re
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any

import httpx


@dataclass
class DiscoveredJob:
    source_slug: str
    external_id: str
    title: str
    company: str
    location: str = ""
    work_mode: str = "unspecified"
    employment_type: str = "full_time"
    seniority: str = "unspecified"
    description_raw: str = ""
    apply_url: str = ""

    @property
    def dedup_hash(self) -> str:
        norm = f"{self.company.lower().strip()}|{self.title.lower().strip()}|{self.location.lower().strip()}"
        return hashlib.sha256(norm.encode("utf-8")).hexdigest()


@dataclass
class PortalCapabilities:
    job_discovery: bool = False
    job_details: bool = False
    authentication: bool = False
    application_preparation: bool = True
    application_submission: bool = False
    status_retrieval: bool = False

    def to_dict(self) -> dict[str, bool]:
        return {
            "job_discovery": self.job_discovery,
            "job_details": self.job_details,
            "authentication": self.authentication,
            "application_preparation": self.application_preparation,
            "application_submission": self.application_submission,
            "status_retrieval": self.status_retrieval,
        }


class JobSourceAdapter(ABC):
    slug: str
    display_name: str
    integration_tier: str  # official_public | partner_gated | handoff_only
    capabilities: PortalCapabilities
    limitations: str = ""

    async def search_jobs(
        self,
        *,
        query: str = "",
        location: str = "",
        board_tokens: list[str] | None = None,
        client: httpx.AsyncClient | None = None,
    ) -> list[DiscoveredJob]:
        return []

    def supports_auto_connect(self) -> bool:
        return self.capabilities.authentication

    def supports_auto_submit(self) -> bool:
        return self.capabilities.application_submission


def _strip_html(raw: str) -> str:
    return re.sub(r"<[^>]+>", " ", raw or "").replace("&nbsp;", " ").strip()


class GreenhouseAdapter(JobSourceAdapter):
    slug = "greenhouse"
    display_name = "Greenhouse (Company Career Pages)"
    integration_tier = "official_public"
    capabilities = PortalCapabilities(
        job_discovery=True,
        job_details=True,
        authentication=False,
        application_preparation=True,
        application_submission=False,
        status_retrieval=False,
    )
    limitations = (
        "Public Job Board API supports reading open roles using a company board token. "
        "Application submission requires the employer's private API key, so candidate applications use guided handoff."
    )

    async def search_jobs(
        self,
        *,
        query: str = "",
        location: str = "",
        board_tokens: list[str] | None = None,
        client: httpx.AsyncClient | None = None,
    ) -> list[DiscoveredJob]:
        results: list[DiscoveredJob] = []
        q_low, loc_low = query.lower().strip(), location.lower().strip()
        for token in board_tokens or []:
            url = f"https://boards-api.greenhouse.io/v1/boards/{token.strip()}/jobs?content=true"
            try:
                if client is not None:
                    resp = await client.get(url, timeout=15.0)
                else:
                    async with httpx.AsyncClient(timeout=15.0) as c:
                        resp = await c.get(url)
                if resp.status_code != 200:
                    continue
                data = resp.json()
            except Exception:
                continue
            for item in data.get("jobs", []):
                title = str(item.get("title", ""))
                loc = str((item.get("location") or {}).get("name", ""))
                if q_low and q_low not in title.lower():
                    continue
                if loc_low and loc_low not in loc.lower():
                    continue
                results.append(
                    DiscoveredJob(
                        source_slug=self.slug,
                        external_id=f"{token}:{item.get('id')}",
                        title=title,
                        company=token.capitalize(),
                        location=loc,
                        work_mode="remote" if "remote" in loc.lower() else "unspecified",
                        description_raw=_strip_html(str(item.get("content", ""))),
                        apply_url=str(item.get("absolute_url", "")),
                    )
                )
        return results


class LeverAdapter(JobSourceAdapter):
    slug = "lever"
    display_name = "Lever (Company Career Pages)"
    integration_tier = "official_public"
    capabilities = PortalCapabilities(
        job_discovery=True,
        job_details=True,
        authentication=False,
        application_preparation=True,
        application_submission=False,
        status_retrieval=False,
    )
    limitations = "Public Postings API supports job discovery. Candidate submissions use guided handoff to the official apply URL."

    async def search_jobs(
        self,
        *,
        query: str = "",
        location: str = "",
        board_tokens: list[str] | None = None,
        client: httpx.AsyncClient | None = None,
    ) -> list[DiscoveredJob]:
        results: list[DiscoveredJob] = []
        q_low, loc_low = query.lower().strip(), location.lower().strip()
        for company in board_tokens or []:
            url = f"https://api.lever.co/v0/postings/{company.strip()}?mode=json"
            try:
                if client is not None:
                    resp = await client.get(url, timeout=15.0)
                else:
                    async with httpx.AsyncClient(timeout=15.0) as c:
                        resp = await c.get(url)
                if resp.status_code != 200:
                    continue
                items = resp.json()
            except Exception:
                continue
            for item in items if isinstance(items, list) else []:
                title = str(item.get("text", ""))
                cats = item.get("categories") or {}
                loc = str(cats.get("location", ""))
                if q_low and q_low not in title.lower():
                    continue
                if loc_low and loc_low not in loc.lower():
                    continue
                results.append(
                    DiscoveredJob(
                        source_slug=self.slug,
                        external_id=f"{company}:{item.get('id')}",
                        title=title,
                        company=company.capitalize(),
                        location=loc,
                        work_mode=str(item.get("workplaceType", "unspecified")).lower(),
                        description_raw=_strip_html(str(item.get("descriptionPlain") or item.get("description", ""))),
                        apply_url=str(item.get("applyUrl") or item.get("hostedUrl", "")),
                    )
                )
        return results


class AshbyAdapter(JobSourceAdapter):
    slug = "ashby"
    display_name = "Ashby (Company Career Pages)"
    integration_tier = "official_public"
    capabilities = PortalCapabilities(
        job_discovery=True,
        job_details=True,
        authentication=False,
        application_preparation=True,
        application_submission=False,
        status_retrieval=False,
    )
    limitations = "Public Job Board API supports job discovery. Candidate submissions use guided handoff to jobs.ashbyhq.com."

    async def search_jobs(
        self,
        *,
        query: str = "",
        location: str = "",
        board_tokens: list[str] | None = None,
        client: httpx.AsyncClient | None = None,
    ) -> list[DiscoveredJob]:
        results: list[DiscoveredJob] = []
        q_low, loc_low = query.lower().strip(), location.lower().strip()
        for board in board_tokens or []:
            url = f"https://api.ashbyhq.com/posting-api/job-board/{board.strip()}"
            try:
                if client is not None:
                    resp = await client.get(url, timeout=15.0)
                else:
                    async with httpx.AsyncClient(timeout=15.0) as c:
                        resp = await c.get(url)
                if resp.status_code != 200:
                    continue
                data = resp.json()
            except Exception:
                continue
            for item in data.get("jobs", []):
                title = str(item.get("title", ""))
                loc = str(item.get("location", ""))
                if q_low and q_low not in title.lower():
                    continue
                if loc_low and loc_low not in loc.lower():
                    continue
                results.append(
                    DiscoveredJob(
                        source_slug=self.slug,
                        external_id=f"{board}:{item.get('id')}",
                        title=title,
                        company=board.capitalize(),
                        location=loc,
                        work_mode="remote" if item.get("isRemote") else "unspecified",
                        description_raw=_strip_html(str(item.get("descriptionPlain") or item.get("descriptionHtml", ""))),
                        apply_url=str(item.get("applyUrl") or item.get("jobUrl", "")),
                    )
                )
        return results


class _RestrictedPortalAdapter(JobSourceAdapter):
    def __init__(self, slug: str, display_name: str, tier: str, limitations: str):
        self.slug = slug
        self.display_name = display_name
        self.integration_tier = tier
        self.capabilities = PortalCapabilities(
            job_discovery=False,
            job_details=False,
            authentication=False,
            application_preparation=True,
            application_submission=False,
            status_retrieval=False,
        )
        self.limitations = limitations


PORTAL_ADAPTERS: dict[str, JobSourceAdapter] = {
    "greenhouse": GreenhouseAdapter(),
    "lever": LeverAdapter(),
    "ashby": AshbyAdapter(),
    "company_career": _RestrictedPortalAdapter(
        "company_career",
        "Company Career Pages (Manual JD)",
        "official_public",
        "Paste any company career page JD and link directly; full resume tailoring & tracking supported.",
    ),
    "linkedin": _RestrictedPortalAdapter(
        "linkedin",
        "LinkedIn",
        "partner_gated",
        "No public job-search or candidate apply API. Apply Connect requires LinkedIn Talent Solutions Partner approval; manual handoff used.",
    ),
    "indeed": _RestrictedPortalAdapter(
        "indeed",
        "Indeed",
        "partner_gated",
        "Legacy Publisher search API is deprecated/shut down. Indeed Apply requires formal Partner Console approval; manual handoff used.",
    ),
    "naukri": _RestrictedPortalAdapter(
        "naukri",
        "Naukri",
        "handoff_only",
        "No public candidate/search/apply API. Manual handoff and status tracking only; passwords are never collected.",
    ),
    "internshala": _RestrictedPortalAdapter(
        "internshala",
        "Internshala",
        "handoff_only",
        "No public developer API for searching or submitting applications. Manual handoff only.",
    ),
    "unstop": _RestrictedPortalAdapter(
        "unstop",
        "Unstop",
        "handoff_only",
        "No public candidate apply API (recruiter APIs are closed B2B). Manual handoff only.",
    ),
    "foundit": _RestrictedPortalAdapter(
        "foundit",
        "Foundit",
        "handoff_only",
        "No public candidate search/apply API. Manual handoff only.",
    ),
    "cutshort": _RestrictedPortalAdapter(
        "cutshort",
        "Cutshort",
        "handoff_only",
        "No public candidate application API. Manual handoff only.",
    ),
    "wellfound": _RestrictedPortalAdapter(
        "wellfound",
        "Wellfound",
        "handoff_only",
        "No public candidate write/apply API. Manual handoff only.",
    ),
}
