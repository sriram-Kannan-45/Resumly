from __future__ import annotations

import re
from typing import Any

KNOWN_TECH_TERMS = [
    "kubernetes", "k8s", "docker", "aws", "azure", "gcp", "terraform", "ansible", "jenkins",
    "python", "java", "javascript", "typescript", "go", "golang", "rust", "c++", "c#", "sql",
    "postgresql", "mysql", "mongodb", "redis", "kafka", "rabbitmq", "graphql", "rest",
    "fastapi", "django", "flask", "react", "angular", "vue", "next.js", "node.js", "express",
    "spring boot", "flutter", "dart", "kotlin", "swift", "pytorch", "tensorflow", "scikit-learn",
    "pandas", "numpy", "spark", "snowflake", "bigquery", "tableau", "power bi", "git", "ci/cd", "linux",
]

INFLATION_VERBS = ["spearheaded", "architected", "revolutionized", "single-handedly", "doubled", "tripled"]
NUM_RE = re.compile(r"(?:\$|€|£|₹)?\d+(?:,\d{3})*(?:\.\d+)?%?(?:x|X)?")


def contains_whole_term(text: str, term: str) -> bool:
    pat = rf"(^|[^a-zA-Z0-9+#]){re.escape(term)}(?![a-zA-Z0-9+#])(?!\.[a-zA-Z0-9])"
    return bool(re.search(pat, text, re.IGNORECASE))


def _nums(text: str) -> set[str]:
    return {m.replace(",", "").lower() for m in NUM_RE.findall(text)}


def validate_factual_consistency(
    candidate_corpus: str,
    fact_map: dict[str, str],
    customized: dict[str, Any],
    extra_jd_terms: list[str] | None = None,
) -> dict[str, Any]:
    violations: list[dict[str, Any]] = []
    watched = list({*KNOWN_TECH_TERMS, *[t.strip().lower() for t in (extra_jd_terms or []) if len(t.strip()) >= 2]})
    all_nums = _nums(candidate_corpus)

    def check_statement(text: str, cited_ids: list[str], path: str) -> None:
        if not cited_ids:
            violations.append({
                "severity": "critical",
                "code": "MISSING_CITATION",
                "target_path": path,
                "flagged_span": text[:80],
                "message": "Statement lacks source_fact_ids citation.",
            })
            return
        for fid in cited_ids:
            if fid not in fact_map:
                violations.append({
                    "severity": "critical",
                    "code": "INVALID_CITATION",
                    "target_path": path,
                    "flagged_span": fid,
                    "message": f"Unknown fact_id '{fid}'.",
                })
        src_text = " ".join(fact_map[fid] for fid in cited_ids if fid in fact_map)
        for num in _nums(text):
            if num not in all_nums:
                code = "ALTERED_DATE" if re.match(r"^(?:19|20)\d{2}$", num) else "NEW_METRIC"
                violations.append({
                    "severity": "critical",
                    "code": code,
                    "target_path": path,
                    "flagged_span": num,
                    "message": f"Number/metric '{num}' is unsupported by verified candidate facts.",
                })
        for term in watched:
            if contains_whole_term(text, term) and not contains_whole_term(candidate_corpus, term):
                violations.append({
                    "severity": "critical",
                    "code": "NEW_SKILL",
                    "target_path": path,
                    "flagged_span": term,
                    "message": f"Skill/term '{term}' is absent from verified candidate profile.",
                })
        for verb in INFLATION_VERBS:
            if contains_whole_term(text, verb) and not contains_whole_term(src_text, verb):
                violations.append({
                    "severity": "warning",
                    "code": "SCOPE_INFLATION",
                    "target_path": path,
                    "flagged_span": verb,
                    "message": f"Verb '{verb}' does not appear in original wording.",
                })

    summary = customized.get("summary", {})
    if isinstance(summary, dict) and summary.get("text", "").strip():
        check_statement(summary["text"], list(summary.get("source_fact_ids", [])), "summary.text")

    for ei, exp in enumerate(customized.get("experience", [])):
        for bi, b in enumerate(exp.get("bullets", [])):
            check_statement(str(b.get("text", "")), list(b.get("source_fact_ids", [])), f"experience[{ei}].bullets[{bi}].text")

    for pi, prj in enumerate(customized.get("projects", [])):
        for bi, b in enumerate(prj.get("bullets", [])):
            check_statement(str(b.get("text", "")), list(b.get("source_fact_ids", [])), f"projects[{pi}].bullets[{bi}].text")

    has_crit = any(v["severity"] == "critical" for v in violations)
    return {
        "status": "blocked" if has_crit else ("warning" if violations else "pass"),
        "violations": violations,
    }


ATS_DISCLAIMER = (
    "Internal compatibility estimate only — not an actual ATS vendor score or a guarantee of passing."
)


def compute_ats_report(
    *,
    resume_text: str,
    required_skills: list[str],
    preferred_skills: list[str],
    has_summary: bool,
    has_skills: bool,
    has_experience_or_projects: bool,
    has_education: bool,
    has_email: bool,
    has_phone: bool,
    extraction_confidence: float,
    warnings: list[str],
) -> dict[str, Any]:
    all_kw = list(dict.fromkeys([*required_skills, *preferred_skills]))
    matched = [k for k in all_kw if contains_whole_term(resume_text, k)]
    missing = [k for k in all_kw if not contains_whole_term(resume_text, k)]

    kw_score = round((len(matched) / len(all_kw)) * 100) if all_kw else 75
    req_hit = sum(1 for k in required_skills if contains_whole_term(resume_text, k))
    pref_hit = sum(1 for k in preferred_skills if contains_whole_term(resume_text, k))
    if required_skills and preferred_skills:
        skills_score = round((req_hit / len(required_skills)) * 75 + (pref_hit / len(preferred_skills)) * 25)
    elif required_skills:
        skills_score = round((req_hit / len(required_skills)) * 100)
    elif preferred_skills:
        skills_score = round((pref_hit / len(preferred_skills)) * 100)
    else:
        skills_score = 75

    struct_score = 100
    findings: list[str] = []
    if not has_summary:
        struct_score -= 15
        findings.append("Missing standard Summary section.")
    if not has_skills:
        struct_score -= 20
        findings.append("Missing Skills section.")
    if not has_experience_or_projects:
        struct_score -= 25
        findings.append("Neither Experience nor Projects detected.")
    if not has_education:
        struct_score -= 15
        findings.append("Missing Education section.")
    if any("text box" in w.lower() for w in warnings):
        struct_score -= 20
        findings.append("Floating text boxes detected.")
    if any("table" in w.lower() for w in warnings):
        struct_score -= 10
        findings.append("Tables detected; single-column flow is safer for ATS.")
    struct_score = max(0, struct_score)

    read_score = round(extraction_confidence * 100)
    if any("multi-column" in w.lower() for w in warnings):
        read_score = max(0, read_score - 15)
        findings.append("Multi-column layout detected.")

    comp_score = 100
    if not has_email:
        comp_score -= 25
        findings.append("Missing email address.")
    if not has_phone:
        comp_score -= 15
        findings.append("Missing phone number.")
    comp_score = max(0, comp_score)

    overall = round(kw_score * 0.25 + struct_score * 0.20 + skills_score * 0.20 + read_score * 0.20 + comp_score * 0.15)
    if missing:
        findings.append(f"Missing JD terms (do not invent): {', '.join(missing[:8])}.")

    return {
        "disclaimer": ATS_DISCLAIMER,
        "overall_score": overall,
        "keyword_score": kw_score,
        "skills_score": skills_score,
        "structure_score": struct_score,
        "readability_score": read_score,
        "completeness_score": comp_score,
        "matched_keywords": matched,
        "missing_keywords": missing,
        "findings": findings,
    }
