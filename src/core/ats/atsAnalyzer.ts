import type {
  ATSCompatibilityReport,
  CandidateProfile,
  CustomizedResume,
  JobDescriptionProfile,
} from '../schemas';

export const ATS_DISCLAIMER =
  'Internal compatibility indicator only — not an actual ATS vendor score or a guarantee of passing any employer ATS.';

const WEIGHTS = {
  keyword_relevance: 0.25,
  section_structure: 0.20,
  skill_coverage: 0.20,
  document_readability: 0.20,
  content_completeness: 0.15,
} as const;

const KNOWN_JD_SKILLS = [
  'python', 'java', 'javascript', 'typescript', 'go', 'rust', 'c++', 'c#', 'sql',
  'postgresql', 'mysql', 'mongodb', 'redis', 'kafka', 'graphql', 'rest api', 'rest',
  'fastapi', 'django', 'flask', 'react', 'angular', 'vue', 'next.js', 'node.js', 'express',
  'spring boot', 'flutter', 'dart', 'kotlin', 'swift', 'docker', 'kubernetes', 'aws',
  'azure', 'gcp', 'terraform', 'ci/cd', 'github actions', 'jenkins', 'git', 'linux',
  'pytorch', 'tensorflow', 'scikit-learn', 'pandas', 'numpy', 'machine learning',
  'nlp', 'llm', 'rag', 'tableau', 'power bi', 'agile', 'scrum', 'microservices',
  'unit testing', 'pytest', 'jest', 'vitest', 'playwright', 'html', 'css', 'tailwind',
];

function escapeRe(term: string): string {
  return term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasWholeTerm(text: string, term: string): boolean {
  return new RegExp(`(^|[^a-zA-Z0-9+#])${escapeRe(term)}(?![a-zA-Z0-9+#])(?!\\.[a-zA-Z0-9])`, 'i').test(text);
}

/**
 * Deterministic JD analyzer — runs instantly with zero API cost (used as pre-pass
 * and offline fallback when no API key is configured).
 */
export function analyzeJobDescriptionDeterministic(rawText: string, jdId = `jd_${Date.now().toString(36)}`): JobDescriptionProfile {
  const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const titleLine = lines[0]?.slice(0, 80) || 'Unspecified Role';

  const requiredSkills: JobDescriptionProfile['required_skills'] = [];
  const preferredSkills: JobDescriptionProfile['preferred_skills'] = [];
  const atsKeywords: JobDescriptionProfile['ats_keywords'] = [];

  let mode: 'required' | 'preferred' = 'required';
  const reqTextParts: string[] = [];
  const prefTextParts: string[] = [];

  for (const line of lines) {
    if (/(preferred|nice to have|bonus|optional|plus)/i.test(line) && line.length < 60) {
      mode = 'preferred';
    } else if (/(required|requirements|must have|qualifications)/i.test(line) && line.length < 60) {
      mode = 'required';
    }
    if (mode === 'preferred') prefTextParts.push(line);
    else reqTextParts.push(line);
  }

  const reqCorpus = reqTextParts.join('\n');
  const prefCorpus = prefTextParts.join('\n');

  for (const term of KNOWN_JD_SKILLS) {
    const inReq = hasWholeTerm(reqCorpus, term);
    const inPref = hasWholeTerm(prefCorpus, term);
    if (inReq) {
      requiredSkills.push({ term, jd_quote: '' });
      atsKeywords.push({ term, category: 'technical', priority: 'high' });
    } else if (inPref) {
      preferredSkills.push({ term, jd_quote: '' });
      atsKeywords.push({ term, category: 'technical', priority: 'medium' });
    }
  }

  const yearsMatch = rawText.match(/\b(\d+)\+?\s*(?:years?|yrs?)\b/i);
  const minYears = yearsMatch ? Number(yearsMatch[1]) : null;
  const eduMatches = rawText.match(/(?:bachelor'?s?|master'?s?|ph\.?d\.?|b\.tech|m\.tech|b\.s\.|m\.s\.)[^\n.;]{0,40}/gi) ?? [];

  return {
    schema_version: '1.0',
    jd_id: jdId,
    job_title: titleLine,
    company: null,
    seniority: /\bsenior|sr\./i.test(titleLine)
      ? 'senior'
      : /\bintern/i.test(titleLine)
        ? 'intern'
        : /\bjunior|jr\.|entry/i.test(titleLine)
          ? 'junior'
          : /\blead|principal|staff/i.test(titleLine)
            ? 'lead'
            : /\bmanager/i.test(titleLine)
              ? 'manager'
              : 'unspecified',
    min_years_experience: minYears,
    education_requirements: [...new Set(eduMatches.map((e) => e.trim()))],
    required_skills: requiredSkills,
    preferred_skills: preferredSkills,
    responsibilities: [],
    ats_keywords: atsKeywords,
  };
}

/**
 * Deterministic ATS Compatibility Analyzer using exact weights:
 * Keyword relevance 25% | Section structure 20% | Skill coverage 20% |
 * Document readability 20% | Content completeness 15%
 */
export function evaluateAtsCompatibility(
  profile: CandidateProfile,
  jd: JobDescriptionProfile
): ATSCompatibilityReport {
  const resumeText = [
    profile.raw_text,
    profile.summary?.raw_text ?? '',
    ...profile.skills.map((s) => s.name),
    ...profile.experience.flatMap((e) => [e.company, e.title, ...e.bullets.map((b) => b.raw_text)]),
    ...profile.projects.flatMap((p) => [p.name, ...p.bullets.map((b) => b.raw_text)]),
    ...profile.education.map((e) => `${e.institution} ${e.degree}`),
    ...profile.certifications.map((c) => c.name),
  ]
    .join('\n')
    .toLowerCase();

  // 1. Keyword relevance (25%)
  const allKeywords = jd.ats_keywords.length > 0
    ? jd.ats_keywords
    : [...jd.required_skills.map((s) => ({ term: s.term, priority: 'high' as const })), ...jd.preferred_skills.map((s) => ({ term: s.term, priority: 'medium' as const }))];

  const matchedKeywords: string[] = [];
  const missingKeywords: string[] = [];
  const kwFindings: string[] = [];
  let kwPoints = 0;
  let kwMax = 0;

  for (const kw of allKeywords) {
    const w = kw.priority === 'high' ? 2 : 1;
    kwMax += w;
    if (hasWholeTerm(resumeText, kw.term)) {
      matchedKeywords.push(kw.term);
      kwPoints += w;
      const occurrences = (resumeText.match(new RegExp(`(^|[^a-zA-Z0-9+#])${escapeRe(kw.term)}(?![a-zA-Z0-9+#])(?!\\.[a-zA-Z0-9])`, 'gi')) ?? []).length;
      if (occurrences > 6) kwFindings.push(`Keyword "${kw.term}" appears ${occurrences} times (watch for stuffing).`);
    } else {
      missingKeywords.push(kw.term);
    }
  }
  const keywordScore = kwMax > 0 ? Math.round((kwPoints / kwMax) * 100) : 75;
  if (missingKeywords.length > 0) {
    kwFindings.push(`Missing JD keywords (add only if genuinely supported): ${missingKeywords.slice(0, 8).join(', ')}.`);
  }

  // 2. Section structure (20%)
  const structFindings: string[] = [];
  let structScore = 100;
  if (!profile.summary) {
    structScore -= 15;
    structFindings.push('Missing standard Professional Summary section.');
  }
  if (profile.skills.length === 0) {
    structScore -= 20;
    structFindings.push('Missing dedicated Skills section.');
  }
  if (profile.experience.length === 0 && profile.projects.length === 0) {
    structScore -= 25;
    structFindings.push('Neither Experience nor Projects section detected.');
  }
  if (profile.education.length === 0) {
    structScore -= 15;
    structFindings.push('Missing Education section.');
  }
  if (profile.extraction_warnings.some((w) => /text box/i.test(w))) {
    structScore -= 20;
    structFindings.push('Floating text boxes detected — ATS parsers may skip them.');
  }
  if (profile.extraction_warnings.some((w) => /table/i.test(w))) {
    structScore -= 10;
    structFindings.push('Tables detected — prefer single-column linear layout.');
  }
  structScore = Math.max(0, structScore);

  // 3. Skill coverage (20%)
  const reqTotal = jd.required_skills.length;
  const prefTotal = jd.preferred_skills.length;
  const reqMatched = jd.required_skills.filter((s) => hasWholeTerm(resumeText, s.term)).length;
  const prefMatched = jd.preferred_skills.filter((s) => hasWholeTerm(resumeText, s.term)).length;
  const skillFindings: string[] = [];
  let skillScore = 75;
  if (reqTotal + prefTotal > 0) {
    const reqRatio = reqTotal > 0 ? reqMatched / reqTotal : 1;
    const prefRatio = prefTotal > 0 ? prefMatched / prefTotal : 1;
    skillScore = Math.round((reqTotal > 0 && prefTotal > 0 ? reqRatio * 0.75 + prefRatio * 0.25 : reqTotal > 0 ? reqRatio : prefRatio) * 100);
    skillFindings.push(`Required skills matched: ${reqMatched}/${reqTotal}. Preferred matched: ${prefMatched}/${prefTotal}.`);
  } else {
    skillFindings.push('No structured JD skills extracted yet — run AI JD analysis for deeper coverage.');
  }

  // 4. Document readability (20%)
  const readFindings: string[] = [];
  let readScore = Math.round(profile.extraction_confidence * 100);
  if (profile.extraction_warnings.some((w) => /multi-column/i.test(w))) {
    readScore = Math.max(0, readScore - 15);
    readFindings.push('Multi-column layout detected; single-column resumes parse more reliably.');
  }
  if (profile.extraction_warnings.some((w) => /OCR_REQUIRED/i.test(w))) {
    readScore = Math.min(readScore, 25);
    readFindings.push('Scanned/image-only PDF detected — ATS cannot read non-text PDFs.');
  }
  if (profile.extraction_warnings.some((w) => /garbled/i.test(w))) {
    readScore = Math.max(0, readScore - 20);
    readFindings.push('Font encoding/glyph issues detected.');
  }
  if (readFindings.length === 0) {
    readFindings.push('Text extraction is clean and readable.');
  }

  // 5. Content completeness (15%)
  const compFindings: string[] = [];
  let compScore = 100;
  if (!profile.contact.full_name) {
    compScore -= 20;
    compFindings.push('Candidate name not clearly detected at top of resume.');
  }
  if (!profile.contact.email) {
    compScore -= 25;
    compFindings.push('Missing email address.');
  }
  if (!profile.contact.phone) {
    compScore -= 15;
    compFindings.push('Missing phone number.');
  }
  if (profile.extraction_warnings.some((w) => /header\/footer/i.test(w))) {
    compScore -= 15;
    compFindings.push('Contact details appear in DOCX header/footer instead of body.');
  }
  if (profile.experience.some((e) => !e.start_date_raw)) {
    compScore -= 10;
    compFindings.push('Some experience entries lack clearly parsed date ranges.');
  }
  compScore = Math.max(0, compScore);

  const weighted = {
    keyword_relevance: Number((keywordScore * WEIGHTS.keyword_relevance).toFixed(2)),
    section_structure: Number((structScore * WEIGHTS.section_structure).toFixed(2)),
    skill_coverage: Number((skillScore * WEIGHTS.skill_coverage).toFixed(2)),
    document_readability: Number((readScore * WEIGHTS.document_readability).toFixed(2)),
    content_completeness: Number((compScore * WEIGHTS.content_completeness).toFixed(2)),
  };

  const overall = Math.round(
    weighted.keyword_relevance +
      weighted.section_structure +
      weighted.skill_coverage +
      weighted.document_readability +
      weighted.content_completeness
  );

  const band: ATSCompatibilityReport['band'] =
    overall >= 80 ? 'strong' : overall >= 65 ? 'good' : overall >= 45 ? 'needs_attention' : 'poor';

  const recommendations = [
    ...compFindings,
    ...structFindings,
    ...readFindings.filter((f) => !/clean and readable/i.test(f)),
    ...(missingKeywords.length > 0
      ? [`Review missing skills (${missingKeywords.slice(0, 5).join(', ')}) — only add skills you genuinely possess.`]
      : []),
  ].slice(0, 8);

  return {
    disclaimer: ATS_DISCLAIMER,
    overall_score: overall,
    band,
    categories: {
      keyword_relevance: {
        score: keywordScore,
        weight: WEIGHTS.keyword_relevance,
        weighted_points: weighted.keyword_relevance,
        findings: kwFindings,
      },
      section_structure: {
        score: structScore,
        weight: WEIGHTS.section_structure,
        weighted_points: weighted.section_structure,
        findings: structFindings,
      },
      skill_coverage: {
        score: skillScore,
        weight: WEIGHTS.skill_coverage,
        weighted_points: weighted.skill_coverage,
        findings: skillFindings,
      },
      document_readability: {
        score: readScore,
        weight: WEIGHTS.document_readability,
        weighted_points: weighted.document_readability,
        findings: readFindings,
      },
      content_completeness: {
        score: compScore,
        weight: WEIGHTS.content_completeness,
        weighted_points: weighted.content_completeness,
        findings: compFindings,
      },
    },
    matched_keywords: matchedKeywords,
    missing_keywords: missingKeywords,
    recommendations,
  };
}

/**
 * Evaluates ATS compatibility against the actual tailored/edited CustomizedResume
 * (reflecting reordered skills, edited summary, and rewritten bullets).
 */
export function evaluateAtsForCustomized(
  baseProfile: CandidateProfile,
  customized: CustomizedResume,
  jd: JobDescriptionProfile
): ATSCompatibilityReport {
  const flatText = [
    baseProfile.contact.full_name,
    baseProfile.contact.email ?? '',
    baseProfile.contact.phone ?? '',
    customized.summary.text,
    customized.skills_ordered.map((s) => s.name).join(', '),
    ...customized.experience.flatMap((e) => [
      e.company,
      e.title,
      `${e.start_date_raw ?? ''} ${e.end_date_raw ?? ''}`,
      ...e.bullets.map((b) => b.text),
    ]),
    ...customized.projects.flatMap((p) => [p.name, ...p.bullets.map((b) => b.text)]),
    ...customized.education.map((ed) => `${ed.institution} ${ed.degree} ${ed.end_date_raw ?? ''}`),
    ...customized.certifications.map((c) => c.name),
  ].join('\n');

  const syntheticProfile: CandidateProfile = {
    ...baseProfile,
    raw_text: flatText,
    summary: customized.summary.text.trim()
      ? { fact_id: 'sum_tailored', raw_text: customized.summary.text, provenance: 'original_resume' }
      : null,
    skills: customized.skills_ordered.map((s) => ({
      fact_id: s.source_fact_id,
      name: s.name,
      category: null,
      provenance: 'original_resume',
      source_span: '',
    })),
    experience: customized.experience.map((e) => ({
      fact_id: e.source_fact_id,
      company: e.company,
      title: e.title,
      location: e.location,
      start_date_raw: e.start_date_raw,
      end_date_raw: e.end_date_raw,
      is_current: /present|current/i.test(e.end_date_raw ?? ''),
      provenance: 'original_resume',
      bullets: e.bullets.map((b, idx) => ({
        fact_id: b.source_fact_ids[0] ?? `${e.source_fact_id}_b${idx}`,
        raw_text: b.text,
        extracted_metrics: [],
        provenance: 'original_resume',
        source_span: '',
      })),
    })),
    projects: customized.projects.map((p) => ({
      fact_id: p.source_fact_id,
      name: p.name,
      date_raw: p.date_raw,
      url: null,
      technologies: p.technologies,
      provenance: 'original_resume',
      bullets: p.bullets.map((b, idx) => ({
        fact_id: b.source_fact_ids[0] ?? `${p.source_fact_id}_b${idx}`,
        raw_text: b.text,
        extracted_metrics: [],
        provenance: 'original_resume',
        source_span: '',
      })),
    })),
    education: customized.education,
    certifications: customized.certifications,
    // Generated templates are single-column linear layouts (no floating boxes/tables).
    extraction_warnings: [],
    extraction_confidence: Math.max(baseProfile.extraction_confidence, 0.96),
  };

  return evaluateAtsCompatibility(syntheticProfile, jd);
}
