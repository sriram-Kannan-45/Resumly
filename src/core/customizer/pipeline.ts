import { z } from 'zod';
import { evaluateAtsForCustomized } from '../ats/atsAnalyzer';
import { generateStructured } from '../llm/adapter';
import type { ApiProfile, LlmCallOptions } from '../llm/types';
import { redactPii, restorePiiDeep } from '../privacy/piiRedactor';
import {
  buildBulletOptimizePrompt,
  buildQualityReviewPrompt,
  buildSkillMatchPrompt,
  buildSummaryPrompt,
  BULLET_OPTIMIZE_JSON_SCHEMA,
  QUALITY_REVIEW_JSON_SCHEMA,
  SKILL_MATCH_JSON_SCHEMA,
  SUMMARY_JSON_SCHEMA,
} from '../prompts/templates';
import {
  CustomizedBulletSchema,
  SkillMatchMatrixSchema,
  type ATSCompatibilityReport,
  type CandidateProfile,
  type CustomizedResume,
  type FactValidationReport,
  type JobDescriptionProfile,
} from '../schemas';
import { validateCustomizedResume } from '../validation/factValidator';

const SummaryOutputSchema = z.object({
  text: z.string().min(1),
  source_fact_ids: z.array(z.string()).min(1),
});

const BulletOptimizeOutputSchema = z.object({
  bullets: z.array(CustomizedBulletSchema),
});

const QualityReviewOutputSchema = z.object({
  readability_notes: z.array(z.string()),
  suggestions: z.array(z.string()),
});

export interface PipelineProgress {
  stage: 'match' | 'summary' | 'bullets' | 'validate' | 'repair' | 'review' | 'ats' | 'done';
  message: string;
  pct: number;
}

export interface CustomizePipelineResult {
  customized: CustomizedResume;
  factReport: FactValidationReport;
  atsReport: ATSCompatibilityReport;
  revertedPaths: string[];
  qualityNotes: string[];
  repairCount: number;
  tokensUsedEst: number;
  mode: 'ai' | 'deterministic';
}

function escapeRe(term: string): string {
  return term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesTerm(text: string, term: string): boolean {
  return new RegExp(`(^|[^a-zA-Z0-9+#])${escapeRe(term)}(?![a-zA-Z0-9+#])(?!\\.[a-zA-Z0-9])`, 'i').test(text);
}

function buildFactRegistryBlock(profile: CandidateProfile): string {
  const lines: string[] = [];
  if (profile.summary) lines.push(`[${profile.summary.fact_id}] SUMMARY: ${profile.summary.raw_text}`);
  for (const s of profile.skills) lines.push(`[${s.fact_id}] SKILL: ${s.name}`);
  for (const e of profile.experience) {
    lines.push(`[${e.fact_id}] ROLE: ${e.title || 'Role'} @ ${e.company} (${e.start_date_raw ?? ''} - ${e.end_date_raw ?? ''})`);
    for (const b of e.bullets) lines.push(`[${b.fact_id}] ${b.raw_text}`);
  }
  for (const p of profile.projects) {
    lines.push(`[${p.fact_id}] PROJECT: ${p.name}`);
    for (const b of p.bullets) lines.push(`[${b.fact_id}] ${b.raw_text}`);
  }
  for (const ed of profile.education) lines.push(`[${ed.fact_id}] EDU: ${ed.degree} - ${ed.institution}`);
  for (const c of profile.certifications) lines.push(`[${c.fact_id}] CERT: ${c.name}`);
  return lines.join('\n');
}

function getAllJdTerms(jd: JobDescriptionProfile): string[] {
  return [
    ...new Set([
      ...jd.required_skills.map((s) => s.term),
      ...jd.preferred_skills.map((s) => s.term),
      ...jd.ats_keywords.map((k) => k.term),
    ]),
  ];
}

function orderSkillsByJd(
  profile: CandidateProfile,
  jdTerms: string[]
): CustomizedResume['skills_ordered'] {
  const lowerTerms = jdTerms.map((t) => t.toLowerCase());
  const mapped = profile.skills.map((s) => {
    const matched = jdTerms.filter((t) => matchesTerm(s.name, t));
    const exactMatch = lowerTerms.includes(s.name.toLowerCase()) ? 2 : matched.length > 0 ? 1 : 0;
    return {
      score: exactMatch,
      item: {
        name: s.name,
        source_fact_id: s.fact_id,
        matched_jd_terms: matched,
      },
    };
  });
  mapped.sort((a, b) => b.score - a.score);
  return mapped.map((m) => m.item);
}

/**
 * Adds a user-confirmed skill directly to the master CandidateProfile with
 * explicit `user_verified` provenance (never silently invented by AI).
 */
export function addUserVerifiedSkill(
  profile: CandidateProfile,
  skillName: string
): CandidateProfile {
  const cleaned = skillName.trim();
  if (!cleaned) return profile;
  const exists = profile.skills.some((s) => s.name.toLowerCase() === cleaned.toLowerCase());
  if (exists) return profile;
  const nextId = `skl_uv_${Date.now().toString(36)}`;
  return {
    ...profile,
    raw_text: `${profile.raw_text}\n${cleaned}`,
    skills: [
      ...profile.skills,
      {
        fact_id: nextId,
        name: cleaned,
        category: 'user_verified',
        provenance: 'user_verified',
        source_span: 'user_input',
      },
    ],
    updated_at: new Date().toISOString(),
  };
}

/**
 * Zero-API-call deterministic tailoring: reorders verified skills and bullets
 * by JD relevance while keeping every single word and metric verbatim.
 */
export function customizeResumeDeterministic(
  profile: CandidateProfile,
  jd: JobDescriptionProfile
): CustomizePipelineResult {
  const jdTerms = getAllJdTerms(jd);
  const fullCorpus = [profile.raw_text, ...profile.skills.map((s) => s.name)].join('\n');

  const missing_skills: CustomizedResume['missing_skills'] = [];
  for (const s of jd.required_skills) {
    if (!matchesTerm(fullCorpus, s.term)) {
      missing_skills.push({
        term: s.term,
        requirement_level: 'required',
        reason: 'Not found in verified candidate profile',
      });
    }
  }
  for (const s of jd.preferred_skills) {
    if (!matchesTerm(fullCorpus, s.term) && !missing_skills.some((m) => m.term.toLowerCase() === s.term.toLowerCase())) {
      missing_skills.push({
        term: s.term,
        requirement_level: 'preferred',
        reason: 'Not found in verified candidate profile',
      });
    }
  }

  const skills_ordered = orderSkillsByJd(profile, jdTerms);
  const summaryText = profile.summary?.raw_text ?? '';
  const summaryIds = profile.summary ? [profile.summary.fact_id] : [];

  const experience: CustomizedResume['experience'] = profile.experience.map((e) => {
    const scoredBullets = e.bullets.map((b, origIdx) => {
      const matched = jdTerms.filter((t) => matchesTerm(b.raw_text, t));
      return { origIdx, score: matched.length, matched, bullet: b };
    });
    scoredBullets.sort((a, b) => b.score - a.score || a.origIdx - b.origIdx);
    return {
      source_fact_id: e.fact_id,
      company: e.company,
      title: e.title,
      location: e.location,
      start_date_raw: e.start_date_raw,
      end_date_raw: e.end_date_raw,
      bullets: scoredBullets.map((sb) => ({
        text: sb.bullet.raw_text,
        source_fact_ids: [sb.bullet.fact_id],
        matched_jd_terms: sb.matched,
        change_type: sb.score > 0 && sb.origIdx !== 0 ? 'reordered' : 'unchanged',
      })),
    };
  });

  const projects: CustomizedResume['projects'] = profile.projects
    .map((p) => {
      const pText = `${p.name} ${p.technologies.join(' ')} ${p.bullets.map((b) => b.raw_text).join(' ')}`;
      const score = jdTerms.filter((t) => matchesTerm(pText, t)).length;
      return {
        score,
        item: {
          source_fact_id: p.fact_id,
          name: p.name,
          date_raw: p.date_raw,
          technologies: p.technologies,
          bullets: p.bullets.map((b) => ({
            text: b.raw_text,
            source_fact_ids: [b.fact_id],
            matched_jd_terms: jdTerms.filter((t) => matchesTerm(b.raw_text, t)),
            change_type: 'unchanged' as const,
          })),
        },
      };
    })
    .sort((a, b) => b.score - a.score)
    .map((x) => x.item);

  const customized: CustomizedResume = {
    schema_version: '1.0',
    generation_id: `gen_${Date.now().toString(36)}`,
    profile_id: profile.profile_id,
    jd_id: jd.jd_id,
    model_id: 'deterministic-local',
    section_order: ['summary', 'skills', 'experience', 'projects', 'education', 'certifications'],
    summary: { text: summaryText, source_fact_ids: summaryIds },
    skills_ordered,
    experience,
    projects,
    education: profile.education,
    certifications: profile.certifications,
    missing_skills,
  };

  const factReport = validateCustomizedResume(profile, customized, jdTerms);
  const atsReport = evaluateAtsForCustomized(profile, customized, jd);
  return {
    customized,
    factReport,
    atsReport,
    revertedPaths: [],
    qualityNotes: ['Deterministic mode: skills and bullets were prioritized without altering wording.'],
    repairCount: 0,
    tokensUsedEst: 0,
    mode: 'deterministic',
  };
}

/**
 * Full Sprint 2 Multi-Stage AI Customization Pipeline:
 * PII Mask -> P03 Match -> P04 Summary -> P05 Bullets -> Immutable Metadata Assembly ->
 * 6-Layer Fact Validation -> Max 2 Targeted Repairs -> Deterministic Auto-Revert ->
 * P08 Quality Review -> ATS Compatibility Evaluation.
 */
export async function customizeResumePipeline(params: {
  profile: CandidateProfile;
  jd: JobDescriptionProfile;
  apiProfile: ApiProfile;
  apiKey: string;
  piiRedactionEnabled?: boolean;
  includeQualityReview?: boolean;
  onProgress?: (p: PipelineProgress) => void;
  llmOptions?: LlmCallOptions;
}): Promise<CustomizePipelineResult> {
  const {
    profile,
    jd,
    apiProfile,
    apiKey,
    piiRedactionEnabled = true,
    includeQualityReview = true,
    onProgress,
    llmOptions,
  } = params;

  const jdTerms = getAllJdTerms(jd);
  const rawFactsBlock = buildFactRegistryBlock(profile);
  const redaction = piiRedactionEnabled
    ? redactPii(rawFactsBlock, { candidateName: profile.contact.full_name })
    : { redactedText: rawFactsBlock, tokenMap: {} };

  const factsBlock = redaction.redactedText;
  const restore = <T,>(v: T): T =>
    piiRedactionEnabled ? restorePiiDeep(v, redaction.tokenMap) : v;

  let tokensUsed = 0;
  let repairCount = 0;
  const revertedPaths: string[] = [];

  // Stage 1 — P03: Skill Match
  onProgress?.({ stage: 'match', message: 'P03: Matching candidate facts with JD...', pct: 15 });
  const matchRes = await generateStructured({
    profile: apiProfile,
    apiKey,
    messages: buildSkillMatchPrompt(factsBlock, JSON.stringify(jd)),
    schema: SkillMatchMatrixSchema,
    jsonSchema: SKILL_MATCH_JSON_SCHEMA,
    schemaName: 'skill_match',
    options: { ...llmOptions, temperature: 0.0, maxOutputTokens: 900 },
  });
  tokensUsed += matchRes.totalInputTokensEst + matchRes.totalOutputTokensEst;

  const fullCorpus = [profile.raw_text, ...profile.skills.map((s) => s.name)].join('\n');
  const verifiedMatchedTerms = matchRes.data.matched_skills
    .map((m) => m.jd_term)
    .filter((t) => matchesTerm(fullCorpus, t));

  // Deterministic double-check guarantees missing required skills never vanish
  const missingMap = new Map<string, CustomizedResume['missing_skills'][number]>();
  for (const ms of matchRes.data.missing_skills) {
    missingMap.set(ms.term.toLowerCase(), ms);
  }
  for (const req of jd.required_skills) {
    if (!matchesTerm(fullCorpus, req.term) && !missingMap.has(req.term.toLowerCase())) {
      missingMap.set(req.term.toLowerCase(), {
        term: req.term,
        requirement_level: 'required',
        reason: 'Absent from verified candidate facts',
      });
    }
  }
  // Remove anything actually present in candidate profile
  for (const [k, v] of Array.from(missingMap.entries())) {
    if (matchesTerm(fullCorpus, v.term)) missingMap.delete(k);
  }

  // Stage 2 — P04: Tailored Summary
  onProgress?.({ stage: 'summary', message: 'P04: Crafting grounded professional summary...', pct: 35 });
  let summaryOut = {
    text: profile.summary?.raw_text ?? '',
    source_fact_ids: profile.summary ? [profile.summary.fact_id] : profile.skills.slice(0, 3).map((s) => s.fact_id),
  };

  if (factsBlock.trim()) {
    const sumRes = await generateStructured({
      profile: apiProfile,
      apiKey,
      messages: buildSummaryPrompt(factsBlock, jd.job_title, verifiedMatchedTerms),
      schema: SummaryOutputSchema,
      jsonSchema: SUMMARY_JSON_SCHEMA,
      schemaName: 'summary_output',
      options: { ...llmOptions, temperature: 0.15, maxOutputTokens: 320 },
    });
    tokensUsed += sumRes.totalInputTokensEst + sumRes.totalOutputTokensEst;
    summaryOut = restore(sumRes.data);
  }

  // Stage 3 — P05: Optimize Experience & Project Bullets
  onProgress?.({ stage: 'bullets', message: 'P05: Polishing experience and project bullets...', pct: 55 });
  const customizedExp: CustomizedResume['experience'] = [];
  for (const exp of profile.experience) {
    if (exp.bullets.length === 0) {
      customizedExp.push({
        source_fact_id: exp.fact_id,
        company: exp.company,
        title: exp.title,
        location: exp.location,
        start_date_raw: exp.start_date_raw,
        end_date_raw: exp.end_date_raw,
        bullets: [],
      });
      continue;
    }

    const res = await generateStructured({
      profile: apiProfile,
      apiKey,
      messages: buildBulletOptimizePrompt(
        `${exp.title || 'Role'} @ ${exp.company}`,
        exp.bullets.map((b) => ({ fact_id: b.fact_id, raw_text: b.raw_text })),
        verifiedMatchedTerms
      ),
      schema: BulletOptimizeOutputSchema,
      jsonSchema: BULLET_OPTIMIZE_JSON_SCHEMA,
      schemaName: 'bullet_optimize',
      options: { ...llmOptions, temperature: 0.15, maxOutputTokens: 900 },
    });
    tokensUsed += res.totalInputTokensEst + res.totalOutputTokensEst;

    // Immutable metadata injected strictly from original `profile.experience`
    customizedExp.push({
      source_fact_id: exp.fact_id,
      company: exp.company,
      title: exp.title,
      location: exp.location,
      start_date_raw: exp.start_date_raw,
      end_date_raw: exp.end_date_raw,
      bullets: restore(res.data.bullets),
    });
  }

  // Prioritize projects by AI match ranking
  const priorityOrder = new Map(matchRes.data.prioritized_project_ids.map((id, idx) => [id, idx]));
  const sortedProjects = [...profile.projects].sort(
    (a, b) => (priorityOrder.get(a.fact_id) ?? 999) - (priorityOrder.get(b.fact_id) ?? 999)
  );
  const customizedProjects: CustomizedResume['projects'] = [];
  for (const prj of sortedProjects) {
    if (prj.bullets.length === 0) {
      customizedProjects.push({
        source_fact_id: prj.fact_id,
        name: prj.name,
        date_raw: prj.date_raw,
        technologies: prj.technologies,
        bullets: [],
      });
      continue;
    }
    const res = await generateStructured({
      profile: apiProfile,
      apiKey,
      messages: buildBulletOptimizePrompt(
        `Project: ${prj.name}`,
        prj.bullets.map((b) => ({ fact_id: b.fact_id, raw_text: b.raw_text })),
        verifiedMatchedTerms
      ),
      schema: BulletOptimizeOutputSchema,
      jsonSchema: BULLET_OPTIMIZE_JSON_SCHEMA,
      schemaName: 'project_bullet_optimize',
      options: { ...llmOptions, temperature: 0.15, maxOutputTokens: 700 },
    });
    tokensUsed += res.totalInputTokensEst + res.totalOutputTokensEst;
    customizedProjects.push({
      source_fact_id: prj.fact_id,
      name: prj.name,
      date_raw: prj.date_raw,
      technologies: prj.technologies,
      bullets: restore(res.data.bullets),
    });
  }

  const customized: CustomizedResume = {
    schema_version: '1.0',
    generation_id: `gen_${Date.now().toString(36)}`,
    profile_id: profile.profile_id,
    jd_id: jd.jd_id,
    model_id: apiProfile.modelId,
    section_order: ['summary', 'skills', 'experience', 'projects', 'education', 'certifications'],
    summary: summaryOut,
    skills_ordered: orderSkillsByJd(profile, jdTerms),
    experience: customizedExp,
    projects: customizedProjects,
    education: profile.education,
    certifications: profile.certifications,
    missing_skills: Array.from(missingMap.values()),
  };

  // Stage 4 — 6-Layer Fact Validation + Targeted Repair (max 2 attempts) + Deterministic Auto-Revert
  onProgress?.({ stage: 'validate', message: 'Running 6-layer factual consistency check...', pct: 75 });
  let factReport = validateCustomizedResume(profile, customized, jdTerms);

  for (let attempt = 0; attempt < 2 && factReport.status === 'blocked'; attempt++) {
    repairCount++;
    onProgress?.({
      stage: 'repair',
      message: `Repairing unsupported claims (attempt ${attempt + 1}/2)...`,
      pct: 80 + attempt * 4,
    });

    const criticals = factReport.violations.filter((v) => v.severity === 'critical');
    const summaryIssues = criticals.filter((v) => v.target_path.startsWith('summary'));
    if (summaryIssues.length > 0) {
      const feedback = summaryIssues.map((v) => v.message).join(' | ');
      const rep = await generateStructured({
        profile: apiProfile,
        apiKey,
        messages: buildSummaryPrompt(factsBlock, jd.job_title, verifiedMatchedTerms, feedback),
        schema: SummaryOutputSchema,
        jsonSchema: SUMMARY_JSON_SCHEMA,
        schemaName: 'summary_repair',
        options: { ...llmOptions, temperature: 0.0, maxOutputTokens: 320 },
      });
      tokensUsed += rep.totalInputTokensEst + rep.totalOutputTokensEst;
      customized.summary = restore(rep.data);
    }

    const expBulletIssues = new Map<number, string[]>();
    for (const v of criticals) {
      const m = v.target_path.match(/^experience\[(\d+)\]\.bullets/);
      if (m) {
        const ei = Number(m[1]);
        const list = expBulletIssues.get(ei) ?? [];
        list.push(v.message);
        expBulletIssues.set(ei, list);
      }
    }
    for (const [ei, msgs] of expBulletIssues.entries()) {
      const origExp = profile.experience.find((e) => e.fact_id === customized.experience[ei]?.source_fact_id);
      if (!origExp) continue;
      const rep = await generateStructured({
        profile: apiProfile,
        apiKey,
        messages: buildBulletOptimizePrompt(
          `${origExp.title || 'Role'} @ ${origExp.company}`,
          origExp.bullets.map((b) => ({ fact_id: b.fact_id, raw_text: b.raw_text })),
          verifiedMatchedTerms,
          msgs.join(' | ')
        ),
        schema: BulletOptimizeOutputSchema,
        jsonSchema: BULLET_OPTIMIZE_JSON_SCHEMA,
        schemaName: 'bullet_repair',
        options: { ...llmOptions, temperature: 0.0, maxOutputTokens: 900 },
      });
      tokensUsed += rep.totalInputTokensEst + rep.totalOutputTokensEst;
      customized.experience[ei].bullets = restore(rep.data.bullets);
    }

    factReport = validateCustomizedResume(profile, customized, jdTerms);
  }

  // Deterministic Auto-Revert guarantee: any STILL-critical bullet/summary reverts verbatim to original
  if (factReport.status === 'blocked') {
    const stillCritical = factReport.violations.filter((v) => v.severity === 'critical');
    if (stillCritical.some((v) => v.target_path.startsWith('summary'))) {
      customized.summary = {
        text: profile.summary?.raw_text ?? '',
        source_fact_ids: profile.summary ? [profile.summary.fact_id] : [],
      };
      revertedPaths.push('summary.text');
    }

    const bulletLookup = new Map<string, string>();
    for (const e of profile.experience) {
      for (const b of e.bullets) bulletLookup.set(b.fact_id, b.raw_text);
    }
    for (const p of profile.projects) {
      for (const b of p.bullets) bulletLookup.set(b.fact_id, b.raw_text);
    }

    for (const v of stillCritical) {
      const em = v.target_path.match(/^experience\[(\d+)\]\.bullets\[(\d+)\]/);
      if (em) {
        const ei = Number(em[1]);
        const bi = Number(em[2]);
        const b = customized.experience[ei]?.bullets[bi];
        const origId = b?.source_fact_ids.find((id) => bulletLookup.has(id));
        if (b && origId) {
          customized.experience[ei].bullets[bi] = {
            text: bulletLookup.get(origId)!,
            source_fact_ids: [origId],
            matched_jd_terms: b.matched_jd_terms,
            change_type: 'unchanged',
          };
          revertedPaths.push(v.target_path);
        }
      }
      const pm = v.target_path.match(/^projects\[(\d+)\]\.bullets\[(\d+)\]/);
      if (pm) {
        const pi = Number(pm[1]);
        const bi = Number(pm[2]);
        const b = customized.projects[pi]?.bullets[bi];
        const origId = b?.source_fact_ids.find((id) => bulletLookup.has(id));
        if (b && origId) {
          customized.projects[pi].bullets[bi] = {
            text: bulletLookup.get(origId)!,
            source_fact_ids: [origId],
            matched_jd_terms: b.matched_jd_terms,
            change_type: 'unchanged',
          };
          revertedPaths.push(v.target_path);
        }
      }
    }
    factReport = validateCustomizedResume(profile, customized, jdTerms);
  }

  // Stage 5 — Optional P08 Quality Review (advisory only)
  const qualityNotes: string[] = [];
  if (includeQualityReview) {
    onProgress?.({ stage: 'review', message: 'P08: Reviewing readability & tone...', pct: 88 });
    try {
      const previewText = [
        customized.summary.text,
        ...customized.experience.flatMap((e) => e.bullets.map((b) => b.text)),
      ].join('\n');
      const rev = await generateStructured({
        profile: apiProfile,
        apiKey,
        messages: buildQualityReviewPrompt(previewText, jd.job_title),
        schema: QualityReviewOutputSchema,
        jsonSchema: QUALITY_REVIEW_JSON_SCHEMA,
        schemaName: 'quality_review',
        maxRepairs: 1,
        options: { ...llmOptions, temperature: 0.1, maxOutputTokens: 350 },
      });
      tokensUsed += rev.totalInputTokensEst + rev.totalOutputTokensEst;
      qualityNotes.push(...rev.data.readability_notes, ...rev.data.suggestions);
    } catch {
      qualityNotes.push('Quality review step skipped (optional advisory check).');
    }
  }

  // Stage 6 — ATS Re-Evaluation on actual tailored resume
  onProgress?.({ stage: 'ats', message: 'Calculating final ATS compatibility report...', pct: 95 });
  const atsReport = evaluateAtsForCustomized(profile, customized, jd);
  onProgress?.({ stage: 'done', message: 'Tailored resume ready.', pct: 100 });

  return {
    customized,
    factReport,
    atsReport,
    revertedPaths: [...new Set(revertedPaths)],
    qualityNotes,
    repairCount,
    tokensUsedEst: tokensUsed,
    mode: 'ai',
  };
}
