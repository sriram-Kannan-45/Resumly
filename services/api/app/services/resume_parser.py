from __future__ import annotations

import hashlib
import io
import re
import zipfile
from dataclasses import dataclass, field
from typing import Any

from docx import Document

MAX_UPLOAD_BYTES = 15 * 1024 * 1024
MAX_DOCX_UNCOMPRESSED = 40 * 1024 * 1024
MAX_DOCX_ENTRIES = 500
MAX_PDF_PAGES = 15

SECTION_MAP = {
    "summary": "summary",
    "professional summary": "summary",
    "objective": "summary",
    "profile": "summary",
    "skills": "skills",
    "technical skills": "skills",
    "core competencies": "skills",
    "experience": "experience",
    "work experience": "experience",
    "professional experience": "experience",
    "internships": "experience",
    "projects": "projects",
    "key projects": "projects",
    "academic projects": "projects",
    "education": "education",
    "certifications": "certifications",
    "certificates": "certifications",
    "licenses": "certifications",
}

EMAIL_RE = re.compile(r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}")
PHONE_RE = re.compile(r"(?<!\d)(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?\d{3,4}[\s.-]?\d{3,4}|\d{5}[\s.-]\d{5}|\d{3,4}[\s.-]\d{3}[\s.-]\d{4})(?!\d)")
DATE_RANGE_RE = re.compile(
    r"((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|\d{4})\s*[-–—to]+\s*((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|\d{4}|Present|Current)",
    re.IGNORECASE,
)
METRIC_RE = re.compile(r"(?:\$|€|£|₹)?\d+(?:,\d{3})*(?:\.\d+)?%?(?:\+|\s?(?:x|X|k|K|m|M|rps|ms))?")


@dataclass
class ParsedResumeData:
    raw_text: str
    sha256: str
    extraction_confidence: float
    warnings: list[str] = field(default_factory=list)
    full_name: str = ""
    email: str | None = None
    phone: str | None = None
    summary_text: str = ""
    skills: list[str] = field(default_factory=list)
    experience: list[dict[str, Any]] = field(default_factory=list)
    projects: list[dict[str, Any]] = field(default_factory=list)
    education: list[dict[str, Any]] = field(default_factory=list)
    certifications: list[dict[str, Any]] = field(default_factory=list)


def _extract_pdf_text(data: bytes) -> tuple[str, list[str]]:
    warnings: list[str] = []
    fitz_mod = None
    try:
        import fitz as fitz_mod  # type: ignore[no-redef]
    except Exception:
        fitz_mod = None

    if fitz_mod is not None:
        try:
            doc = fitz_mod.open(stream=data, filetype="pdf")
        except Exception as exc:
            raise ValueError(f"PDF_PARSE_FAILED: Unable to open PDF ({exc}).") from exc

        if doc.needs_pass:
            doc.close()
            raise ValueError("PDF_ENCRYPTED: Encrypted PDFs cannot be parsed.")
        if doc.page_count > MAX_PDF_PAGES:
            doc.close()
            raise ValueError(f"PDF_TOO_LARGE: Maximum {MAX_PDF_PAGES} pages supported.")

        pages_out: list[str] = []
        try:
            for page in doc:
                blocks = page.get_text("blocks")
                text_blocks = [b for b in blocks if b[6] == 0 and str(b[4]).strip()]
                mid_x = page.rect.width * 0.5
                left_b = [b for b in text_blocks if b[2] < mid_x + 25]
                right_b = [b for b in text_blocks if b[0] > mid_x - 25]
                if len(left_b) >= 3 and len(right_b) >= 3:
                    warnings.append("Multi-column PDF layout detected; please review extracted order.")
                    left_b.sort(key=lambda b: (round(b[1], 1), b[0]))
                    right_b.sort(key=lambda b: (round(b[1], 1), b[0]))
                    wide_top = [b for b in text_blocks if b not in left_b and b not in right_b]
                    wide_top.sort(key=lambda b: b[1])
                    ordered = wide_top + left_b + right_b
                else:
                    ordered = sorted(text_blocks, key=lambda b: (round(b[1], 1), b[0]))
                pages_out.append("\n".join(str(b[4]).strip() for b in ordered))
        finally:
            doc.close()
        full = "\n\n".join(pages_out).strip()
    else:
        # Pure-Python fallback when PyMuPDF native DLLs are unavailable on the host OS.
        from pypdf import PdfReader

        try:
            reader = PdfReader(io.BytesIO(data))
        except Exception as exc:
            raise ValueError(f"PDF_PARSE_FAILED: Unable to open PDF ({exc}).") from exc
        if reader.is_encrypted:
            raise ValueError("PDF_ENCRYPTED: Encrypted PDFs cannot be parsed.")
        if len(reader.pages) > MAX_PDF_PAGES:
            raise ValueError(f"PDF_TOO_LARGE: Maximum {MAX_PDF_PAGES} pages supported.")
        full = "\n\n".join((p.extract_text() or "").strip() for p in reader.pages).strip()
        warnings.append("Parsed using pure-Python pypdf fallback (PyMuPDF native library unavailable on this host).")

    if len(full) < 80:
        warnings.append("OCR_REQUIRED: Very little selectable text found — PDF may be scanned/image-only.")
    if full.count("\ufffd") > 5:
        warnings.append("Garbled font glyphs detected; review extracted text.")
    return full, warnings


def _extract_docx_text(data: bytes) -> tuple[str, list[str]]:
    warnings: list[str] = []
    try:
        zf = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as exc:
        raise ValueError("DOCX_CORRUPT: File is not a valid DOCX archive.") from exc

    with zf:
        infos = zf.infolist()
        if len(infos) > MAX_DOCX_ENTRIES:
            raise ValueError("ZIP_LIMIT_EXCEEDED: Too many entries in DOCX archive.")
        total_size = 0
        for info in infos:
            if ".." in info.filename or info.filename.startswith("/"):
                raise ValueError("ZIP_LIMIT_EXCEEDED: Unsafe path inside DOCX archive.")
            total_size += info.file_size
        if total_size > MAX_DOCX_UNCOMPRESSED:
            raise ValueError("ZIP_LIMIT_EXCEEDED: Uncompressed DOCX exceeds 40 MB safety cap.")
        doc_xml = zf.read("word/document.xml").decode("utf-8", errors="ignore") if "word/document.xml" in zf.namelist() else ""
        if "w:txbxContent" in doc_xml:
            warnings.append("DOCX contains floating text boxes, which many ATS parsers skip.")

    doc = Document(io.BytesIO(data))
    if doc.tables:
        warnings.append("DOCX contains tables; prefer single-column layout for ATS parsing.")

    header_lines: list[str] = []
    for sec in doc.sections:
        for p in sec.header.paragraphs:
            if p.text.strip():
                header_lines.append(p.text.strip())
    if header_lines and EMAIL_RE.search(" ".join(header_lines)):
        warnings.append("Contact info found in DOCX header; move it into the document body for ATS parsers.")

    body_lines = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
    for tbl in doc.tables:
        for row in tbl.rows:
            row_txt = " | ".join(c.text.strip() for c in row.cells if c.text.strip())
            if row_txt:
                body_lines.append(row_txt)

    return "\n".join(header_lines + body_lines).strip(), warnings


def parse_resume_bytes(data: bytes, file_name: str) -> ParsedResumeData:
    if len(data) > MAX_UPLOAD_BYTES:
        raise ValueError("FILE_TOO_LARGE: Maximum upload size is 15 MB.")
    sha = hashlib.sha256(data).hexdigest()
    lower = file_name.lower()

    if lower.endswith(".pdf"):
        raw_text, warnings = _extract_pdf_text(data)
    elif lower.endswith(".docx"):
        raw_text, warnings = _extract_docx_text(data)
    elif lower.endswith(".txt"):
        raw_text, warnings = data.decode("utf-8", errors="replace").strip(), []
    else:
        raise ValueError("UNSUPPORTED_FORMAT: Only PDF, DOCX, and TXT resumes are supported.")

    lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]
    email_m = EMAIL_RE.search(raw_text)
    phone_m = PHONE_RE.search(raw_text)

    buckets: dict[str, list[str]] = {
        "header": [],
        "summary": [],
        "skills": [],
        "experience": [],
        "projects": [],
        "education": [],
        "certifications": [],
    }
    active = "header"
    for ln in lines:
        norm = re.sub(r"^[\d.\s•\-–—]+|[:\s]+$", "", ln).lower().strip()
        if norm in SECTION_MAP and len(ln) <= 40:
            active = SECTION_MAP[norm]
            continue
        buckets[active].append(ln)

    full_name = next(
        (ln for ln in buckets["header"] if 3 <= len(ln) <= 60 and "@" not in ln and not re.search(r"\d{5,}", ln)),
        "",
    )

    skills: list[str] = []
    seen: set[str] = set()
    for ln in buckets["skills"]:
        cleaned = re.sub(r"^[a-zA-Z\s/&]+:\s*", "", ln)
        for part in re.split(r"[,|;•·]", cleaned):
            term = part.strip().lstrip("-* ").strip()
            if 1 <= len(term) <= 50 and term.lower() not in seen:
                seen.add(term.lower())
                skills.append(term)

    experience: list[dict[str, Any]] = []
    if buckets["experience"]:
        cur: dict[str, Any] = {
            "company": buckets["experience"][0],
            "title": "",
            "start_date_raw": None,
            "end_date_raw": None,
            "is_current": False,
            "bullets": [],
        }
        for i, ln in enumerate(buckets["experience"]):
            is_bullet = ln.startswith(("•", "-", "*", "▪"))
            dm = DATE_RANGE_RE.search(ln)
            if not is_bullet and dm and i > 0 and cur["bullets"]:
                experience.append(cur)
                cur = {
                    "company": DATE_RANGE_RE.sub("", ln).strip(" |,–—-") or ln,
                    "title": "",
                    "start_date_raw": dm.group(1),
                    "end_date_raw": dm.group(2),
                    "is_current": bool(re.search(r"present|current", dm.group(2), re.IGNORECASE)),
                    "bullets": [],
                }
            elif i == 0 and dm:
                cur["company"] = DATE_RANGE_RE.sub("", ln).strip(" |,–—-") or ln
                cur["start_date_raw"] = dm.group(1)
                cur["end_date_raw"] = dm.group(2)
                cur["is_current"] = bool(re.search(r"present|current", dm.group(2), re.IGNORECASE))
            else:
                txt = ln.lstrip("•-*▪ ").strip()
                cur["bullets"].append(
                    {
                        "fact_id": f"exp_{len(experience)+1:02d}_b{len(cur['bullets'])+1:02d}",
                        "raw_text": txt,
                        "metrics": [m for m in METRIC_RE.findall(txt) if any(c.isdigit() for c in m)],
                    }
                )
        experience.append(cur)

    projects: list[dict[str, Any]] = []
    if buckets["projects"]:
        projects.append(
            {
                "name": buckets["projects"][0].lstrip("•-* ").strip()[:80],
                "technologies": [],
                "bullets": [
                    {
                        "fact_id": f"prj_01_b{idx+1:02d}",
                        "raw_text": ln.lstrip("•-* ").strip(),
                    }
                    for idx, ln in enumerate(buckets["projects"])
                ],
            }
        )

    education = [
        {
            "institution": ln,
            "degree": ln,
            "end_date_raw": (re.findall(r"\b(?:19|20)\d{2}\b", ln) or [None])[-1],
        }
        for ln in buckets["education"]
    ]
    certifications = [
        {
            "name": ln.lstrip("•-* ").strip(),
            "date_raw": (re.findall(r"\b(?:19|20)\d{2}\b", ln) or [None])[0],
        }
        for ln in buckets["certifications"]
    ]

    conf = 1.0
    if len(raw_text) < 150:
        conf -= 0.45
    if not email_m:
        conf -= 0.12
        warnings.append("No email detected in resume.")
    if not skills and not experience:
        conf -= 0.25
        warnings.append("Standard Skills/Experience sections were not detected.")
    if any(w.startswith("OCR_REQUIRED") for w in warnings):
        conf = min(conf, 0.25)
    conf = round(max(0.1, min(1.0, conf)), 2)

    return ParsedResumeData(
        raw_text=raw_text,
        sha256=sha,
        extraction_confidence=conf,
        warnings=warnings,
        full_name=full_name,
        email=email_m.group(0) if email_m else None,
        phone=phone_m.group(0) if phone_m else None,
        summary_text=" ".join(buckets["summary"]).strip(),
        skills=skills,
        experience=experience,
        projects=projects,
        education=education,
        certifications=certifications,
    )
