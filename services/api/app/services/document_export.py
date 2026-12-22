from __future__ import annotations

import io
import re
from typing import Any

from docx import Document
from docx.shared import Pt
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.platypus import HRFlowable, Paragraph, SimpleDocTemplate, Spacer


def _safe_text(val: str) -> str:
    return (
        val.replace("\u2018", "'")
        .replace("\u2019", "'")
        .replace("\u201c", '"')
        .replace("\u201d", '"')
        .replace("\u2013", "-")
        .replace("\u2014", "-")
        .replace("\u2192", "->")
        .replace("\u20b9", "INR ")
    )


def render_resume_docx(content: dict[str, Any], candidate_contact: dict[str, str | None]) -> bytes:
    doc = Document()
    style = doc.styles["Normal"]
    style.font.name = "Calibri"
    style.font.size = Pt(10)

    name = candidate_contact.get("full_name") or "Candidate Name"
    h = doc.add_heading(name, level=1)
    if h.runs:
        h.runs[0].font.size = Pt(18)

    contact_parts = [p for p in [candidate_contact.get("email"), candidate_contact.get("phone"), candidate_contact.get("location")] if p]
    if contact_parts:
        doc.add_paragraph("  |  ".join(contact_parts))

    summary_txt = str((content.get("summary") or {}).get("text", "")).strip()
    if summary_txt:
        doc.add_heading("SUMMARY", level=2)
        doc.add_paragraph(summary_txt)

    skills = content.get("skills_ordered") or []
    if skills:
        doc.add_heading("SKILLS", level=2)
        doc.add_paragraph(", ".join(str(s.get("name", "")) for s in skills if s.get("name")))

    exps = content.get("experience") or []
    if exps:
        doc.add_heading("EXPERIENCE", level=2)
        for e in exps:
            hdr = f"{e.get('title', '')} - {e.get('company', '')}".strip(" -")
            dates = " - ".join(p for p in [e.get("start_date_raw"), e.get("end_date_raw")] if p)
            p = doc.add_paragraph()
            r = p.add_run(f"{hdr}    {dates}".strip())
            r.bold = True
            for b in e.get("bullets", []):
                doc.add_paragraph(str(b.get("text", "")), style="List Bullet")

    projects = content.get("projects") or []
    if projects:
        doc.add_heading("PROJECTS", level=2)
        for prj in projects:
            p = doc.add_paragraph()
            r = p.add_run(str(prj.get("name", "")))
            r.bold = True
            for b in prj.get("bullets", []):
                doc.add_paragraph(str(b.get("text", "")), style="List Bullet")

    edus = content.get("education") or []
    if edus:
        doc.add_heading("EDUCATION", level=2)
        for ed in edus:
            doc.add_paragraph(str(ed.get("degree") or ed.get("institution") or ""))

    certs = content.get("certifications") or []
    if certs:
        doc.add_heading("CERTIFICATIONS", level=2)
        for c in certs:
            doc.add_paragraph(str(c.get("name", "")), style="List Bullet")

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def render_resume_pdf(content: dict[str, Any], candidate_contact: dict[str, str | None]) -> bytes:
    """
    Pure-Python ReportLab ATS-safe single-column PDF export (selectable text, zero LibreOffice requirement).
    """
    buf = io.BytesIO()
    pdf = SimpleDocTemplate(buf, pagesize=letter, leftMargin=44, rightMargin=44, topMargin=40, bottomMargin=40)
    styles = getSampleStyleSheet()
    emerald = HexColor("#047857")
    name_style = ParagraphStyle("Name", parent=styles["Heading1"], fontSize=18, textColor=emerald, spaceAfter=4)
    contact_style = ParagraphStyle("Contact", parent=styles["Normal"], fontSize=9, textColor=HexColor("#475569"), spaceAfter=10)
    sec_style = ParagraphStyle("Section", parent=styles["Heading2"], fontSize=11, textColor=emerald, spaceBefore=10, spaceAfter=2)
    body_style = ParagraphStyle("Body", parent=styles["Normal"], fontSize=9.5, leading=13, spaceAfter=4)
    bullet_style = ParagraphStyle("Bullet", parent=body_style, leftIndent=12, spaceAfter=2)

    def esc(t: str) -> str:
        s = _safe_text(t)
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

    story: list[Any] = [Paragraph(esc(candidate_contact.get("full_name") or "Candidate Name"), name_style)]
    contact_parts = [p for p in [candidate_contact.get("email"), candidate_contact.get("phone"), candidate_contact.get("location")] if p]
    if contact_parts:
        story.append(Paragraph(esc("  |  ".join(contact_parts)), contact_style))

    def add_section(label: str) -> None:
        story.append(Paragraph(esc(label), sec_style))
        story.append(HRFlowable(width="100%", thickness=0.8, color=emerald, spaceAfter=5))

    summary_txt = str((content.get("summary") or {}).get("text", "")).strip()
    if summary_txt:
        add_section("SUMMARY")
        story.append(Paragraph(esc(summary_txt), body_style))

    skills = content.get("skills_ordered") or []
    if skills:
        add_section("SKILLS")
        story.append(Paragraph(esc(", ".join(str(s.get("name", "")) for s in skills if s.get("name"))), body_style))

    exps = content.get("experience") or []
    if exps:
        add_section("EXPERIENCE")
        for e in exps:
            hdr = f"{e.get('title', '')} - {e.get('company', '')}".strip(" -")
            dates = " - ".join(p for p in [e.get("start_date_raw"), e.get("end_date_raw")] if p)
            story.append(Paragraph(f"<b>{esc(hdr)}</b>  {esc(dates)}", body_style))
            for b in e.get("bullets", []):
                story.append(Paragraph(f"- {esc(str(b.get('text', '')))}", bullet_style))
            story.append(Spacer(1, 3))

    projects = content.get("projects") or []
    if projects:
        add_section("PROJECTS")
        for prj in projects:
            story.append(Paragraph(f"<b>{esc(str(prj.get('name', '')))}</b>", body_style))
            for b in prj.get("bullets", []):
                story.append(Paragraph(f"- {esc(str(b.get('text', '')))}", bullet_style))

    edus = content.get("education") or []
    if edus:
        add_section("EDUCATION")
        for ed in edus:
            story.append(Paragraph(esc(str(ed.get("degree") or ed.get("institution") or "")), body_style))

    certs = content.get("certifications") or []
    if certs:
        add_section("CERTIFICATIONS")
        for c in certs:
            story.append(Paragraph(f"- {esc(str(c.get('name', '')))}", bullet_style))

    pdf.build(story)
    return buf.getvalue()


def extract_jd_skills_deterministic(raw_jd: str) -> tuple[list[str], list[str]]:
    known = [
        "python", "java", "javascript", "typescript", "go", "rust", "c++", "c#", "sql",
        "postgresql", "mysql", "mongodb", "redis", "kafka", "graphql", "rest api", "rest",
        "fastapi", "django", "flask", "react", "angular", "vue", "next.js", "node.js",
        "flutter", "dart", "kotlin", "swift", "docker", "kubernetes", "aws", "azure", "gcp",
        "terraform", "ci/cd", "git", "linux", "pytorch", "tensorflow", "machine learning",
    ]
    mode = "required"
    req_lines: list[str] = []
    pref_lines: list[str] = []
    for ln in raw_jd.splitlines():
        s = ln.strip()
        if re.search(r"preferred|nice to have|bonus|optional", s, re.IGNORECASE) and len(s) < 60:
            mode = "preferred"
        elif re.search(r"required|requirements|must have|qualifications", s, re.IGNORECASE) and len(s) < 60:
            mode = "required"
        (pref_lines if mode == "preferred" else req_lines).append(s)

    req_txt, pref_txt = "\n".join(req_lines), "\n".join(pref_lines)

    def has_term(txt: str, term: str) -> bool:
        return bool(re.search(rf"(^|[^a-zA-Z0-9+#]){re.escape(term)}(?![a-zA-Z0-9+#])(?!\.[a-zA-Z0-9])", txt, re.IGNORECASE))

    req = [t for t in known if has_term(req_txt, t)]
    pref = [t for t in known if t not in req and has_term(pref_txt, t)]
    return req, pref
