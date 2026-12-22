import { describe, expect, it } from 'vitest';
import {
  analyzeJobDescriptionDeterministic,
  ATS_DISCLAIMER,
  evaluateAtsCompatibility,
} from '../src/core/ats/atsAnalyzer';
import { buildCandidateProfileFromText } from '../src/core/parser/resumeParser';

describe('atsAnalyzer', () => {
  it('separates required vs preferred JD skills deterministically', () => {
    const jd = analyzeJobDescriptionDeterministic(`Senior Python Engineer
Requirements
3+ years experience with Python, FastAPI, PostgreSQL, Docker.
Bachelor's degree in Computer Science.
Preferred
Kubernetes and AWS are a plus.`);

    expect(jd.seniority).toBe('senior');
    expect(jd.min_years_experience).toBe(3);
    expect(jd.required_skills.map((s) => s.term)).toEqual(expect.arrayContaining(['python', 'fastapi', 'postgresql', 'docker']));
    expect(jd.preferred_skills.map((s) => s.term)).toEqual(expect.arrayContaining(['kubernetes', 'aws']));
  });

  it('uses exact weights 25/20/20/20/15 and includes disclaimer', () => {
    const profile = buildCandidateProfileFromText({
      rawText: `Priya Nair
priya@example.com | +91 98765 43210
Summary
Backend engineer building reliable Python services.
Skills
Python, FastAPI, PostgreSQL
Experience
Acme Ltd Jan 2022 - Present
- Built FastAPI REST services.
Education
B.Tech Computer Science 2021`,
      fileName: 'priya.txt',
      fileType: 'txt',
    });

    const jd = analyzeJobDescriptionDeterministic(`Python Engineer
Required
Python, FastAPI, PostgreSQL, Kubernetes`);

    const report = evaluateAtsCompatibility(profile, jd);
    expect(report.disclaimer).toBe(ATS_DISCLAIMER);
    expect(report.categories.keyword_relevance.weight).toBe(0.25);
    expect(report.categories.section_structure.weight).toBe(0.2);
    expect(report.categories.skill_coverage.weight).toBe(0.2);
    expect(report.categories.document_readability.weight).toBe(0.2);
    expect(report.categories.content_completeness.weight).toBe(0.15);
    expect(report.matched_keywords).toEqual(expect.arrayContaining(['python', 'fastapi', 'postgresql']));
    expect(report.missing_keywords).toContain('kubernetes');
    expect(report.overall_score).toBeGreaterThanOrEqual(70);
  });
});
