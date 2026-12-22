import { describe, expect, it } from 'vitest';
import type { CandidateProfile, CustomizedResume } from '../src/core/schemas';
import { validateCustomizedResume } from '../src/core/validation/factValidator';

const BASE_PROFILE: CandidateProfile = {
  schema_version: '1.0',
  profile_id: 'prof_1',
  label: 'Base',
  source_file_name: 'resume.txt',
  source_file_type: 'txt',
  source_sha256: '',
  raw_text: 'Python FastAPI PostgreSQL Built REST APIs serving 500 requests per second. Reduced latency by 30%.',
  extraction_confidence: 1,
  extraction_warnings: [],
  contact: { full_name: 'Dev User', email: 'dev@example.com', phone: '555-123-4567', location: null, links: [] },
  summary: { fact_id: 'sum_001', raw_text: 'Backend engineer specializing in Python and FastAPI.', provenance: 'original_resume' },
  skills: [
    { fact_id: 'skl_001', name: 'Python', category: null, provenance: 'original_resume', source_span: '' },
    { fact_id: 'skl_002', name: 'FastAPI', category: null, provenance: 'original_resume', source_span: '' },
  ],
  experience: [
    {
      fact_id: 'exp_01',
      company: 'Acme Corp',
      title: 'Backend Engineer',
      location: null,
      start_date_raw: 'Jan 2022',
      end_date_raw: 'Present',
      is_current: true,
      provenance: 'original_resume',
      bullets: [
        {
          fact_id: 'exp_01_b01',
          raw_text: 'Built REST APIs with FastAPI serving 500 requests per second and reduced latency by 30%.',
          extracted_metrics: ['500', '30%'],
          provenance: 'original_resume',
          source_span: '',
        },
      ],
    },
  ],
  projects: [],
  education: [],
  certifications: [],
  updated_at: '',
};

function makeCustomized(overrides: Partial<CustomizedResume> = {}): CustomizedResume {
  return {
    schema_version: '1.0',
    generation_id: 'gen_1',
    profile_id: 'prof_1',
    jd_id: 'jd_1',
    model_id: 'mock',
    section_order: ['summary', 'skills', 'experience'],
    summary: { text: 'Backend engineer experienced with Python and FastAPI.', source_fact_ids: ['sum_001'] },
    skills_ordered: [
      { name: 'Python', source_fact_id: 'skl_001', matched_jd_terms: ['Python'] },
      { name: 'FastAPI', source_fact_id: 'skl_002', matched_jd_terms: ['FastAPI'] },
    ],
    experience: [
      {
        source_fact_id: 'exp_01',
        company: 'Acme Corp',
        title: 'Backend Engineer',
        location: null,
        start_date_raw: 'Jan 2022',
        end_date_raw: 'Present',
        bullets: [
          {
            text: 'Developed FastAPI REST APIs handling 500 requests per second, cutting latency by 30%.',
            source_fact_ids: ['exp_01_b01'],
            matched_jd_terms: ['FastAPI'],
            change_type: 'rephrased',
          },
        ],
      },
    ],
    projects: [],
    education: [],
    certifications: [],
    missing_skills: [{ term: 'Kubernetes', requirement_level: 'required', reason: 'Absent' }],
    ...overrides,
  };
}

describe('factValidator', () => {
  it('passes cleanly grounded rewrites', () => {
    const report = validateCustomizedResume(BASE_PROFILE, makeCustomized(), ['Kubernetes']);
    expect(report.status).toBe('pass');
    expect(report.violations).toHaveLength(0);
  });

  it('blocks invented skills, altered metrics, drifted dates, and missing citations', () => {
    const bad = makeCustomized({
      summary: { text: 'Senior Kubernetes engineer who tripled revenue.', source_fact_ids: [] },
      experience: [
        {
          source_fact_id: 'exp_01',
          company: 'Acme Corp',
          title: 'Principal Engineer', // drifted!
          location: null,
          start_date_raw: 'Jan 2020', // altered!
          end_date_raw: 'Present',
          bullets: [
            {
              text: 'Built Kubernetes APIs cutting latency by 80% using AWS.',
              source_fact_ids: ['exp_01_b01'],
              matched_jd_terms: [],
              change_type: 'rephrased',
            },
          ],
        },
      ],
    });
    const report = validateCustomizedResume(BASE_PROFILE, bad, ['Kubernetes', 'AWS']);
    expect(report.status).toBe('blocked');
    const codes = report.violations.map((v) => v.code);
    expect(codes).toContain('MISSING_CITATION');
    expect(codes).toContain('IMMUTABLE_FIELD_DRIFT');
    expect(codes).toContain('ALTERED_DATE');
    expect(codes).toContain('NEW_METRIC');
    expect(codes).toContain('NEW_SKILL');
  });

  it('flags scope-inflation verbs as warning', () => {
    const inflated = makeCustomized({
      experience: [
        {
          source_fact_id: 'exp_01',
          company: 'Acme Corp',
          title: 'Backend Engineer',
          location: null,
          start_date_raw: 'Jan 2022',
          end_date_raw: 'Present',
          bullets: [
            {
              text: 'Spearheaded FastAPI REST APIs handling 500 requests per second, cutting latency by 30%.',
              source_fact_ids: ['exp_01_b01'],
              matched_jd_terms: [],
              change_type: 'rephrased',
            },
          ],
        },
      ],
    });
    const report = validateCustomizedResume(BASE_PROFILE, inflated);
    expect(report.status).toBe('warning');
    expect(report.violations[0].code).toBe('SCOPE_INFLATION');
  });
});
