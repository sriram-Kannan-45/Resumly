import { describe, expect, it, vi } from 'vitest';
import {
  addUserVerifiedSkill,
  customizeResumeDeterministic,
  customizeResumePipeline,
} from '../src/core/customizer/pipeline';
import type { ApiProfile } from '../src/core/llm/types';
import { buildCandidateProfileFromText } from '../src/core/parser/resumeParser';
import { analyzeJobDescriptionDeterministic } from '../src/core/ats/atsAnalyzer';

const SAMPLE_RESUME = `Asha Verma
asha.verma@example.com | +91 98765 43210 | linkedin.com/in/ashaverma
Summary
Backend engineer building reliable Python APIs.
Skills
Docker, Python, FastAPI, PostgreSQL
Experience
Acme Corp Jan 2022 - Present
- Wrote unit tests for internal tooling.
- Built REST APIs with FastAPI serving 500 requests per second.
Projects
Mini Cache
- Built an in-memory cache in Python.
Education
B.Tech Computer Science 2021`;

const SAMPLE_JD = `Senior Python Backend Engineer
Required
3+ years with Python, FastAPI, PostgreSQL, Kubernetes.
Preferred
AWS and Docker.`;

function makeApiProfile(): ApiProfile {
  return {
    id: 'api_1',
    label: 'Mock',
    presetId: 'openai',
    kind: 'openai-compatible',
    baseUrl: 'https://api.example.com/v1',
    modelId: 'mock-model',
    authHeader: 'Authorization',
    authPrefix: 'Bearer ',
    routingMode: 'direct',
    relayUrl: '/v1/relay/chat',
    timeoutMs: 5000,
    maxRetries: 1,
    isDefault: true,
    createdAt: '',
    updatedAt: '',
  };
}

describe('customizer pipeline (Sprint 2)', () => {
  it('reorders skills and bullets deterministically without modifying wording or inventing missing skills', () => {
    const profile = buildCandidateProfileFromText({
      rawText: SAMPLE_RESUME,
      fileName: 'asha.txt',
      fileType: 'txt',
    });
    const jd = analyzeJobDescriptionDeterministic(SAMPLE_JD);
    const res = customizeResumeDeterministic(profile, jd);

    expect(res.mode).toBe('deterministic');
    expect(res.factReport.status).toBe('pass');
    // Missing required skill Kubernetes MUST stay in missing_skills only!
    expect(res.customized.missing_skills.map((m) => m.term)).toEqual(expect.arrayContaining(['kubernetes', 'aws']));
    // Experience bullet mentioning FastAPI moves to top!
    expect(res.customized.experience[0].bullets[0].text).toContain('500 requests per second');
    expect(res.atsReport.overall_score).toBeGreaterThan(50);
  });

  it('adds user-verified skill explicitly with user_verified provenance', () => {
    const profile = buildCandidateProfileFromText({
      rawText: SAMPLE_RESUME,
      fileName: 'asha.txt',
      fileType: 'txt',
    });
    const updated = addUserVerifiedSkill(profile, 'Kubernetes');
    const added = updated.skills.find((s) => s.name === 'Kubernetes');
    expect(added?.provenance).toBe('user_verified');
    // Original profile MUST remain immutable
    expect(profile.skills.some((s) => s.name === 'Kubernetes')).toBe(false);
  });

  it('redacts PII before sending to API, repairs hallucinated claims, and auto-reverts stubborn violations', async () => {
    const profile = buildCandidateProfileFromText({
      rawText: SAMPLE_RESUME,
      fileName: 'asha.txt',
      fileType: 'txt',
    });
    const jd = analyzeJobDescriptionDeterministic(SAMPLE_JD);
    const sentBodies: string[] = [];

    const mockFetch = vi.fn().mockImplementation(async (_url, init) => {
      const bodyStr = String(init?.body ?? '');
      sentBodies.push(bodyStr);

      // Assert PII NEVER leaves device!
      expect(bodyStr).not.toContain('asha.verma@example.com');
      expect(bodyStr).not.toContain('98765 43210');
      expect(bodyStr).not.toContain('linkedin.com/in/ashaverma');
      expect(bodyStr).not.toContain('Asha Verma');

      const body = JSON.parse(bodyStr);
      const schemaName = body?.response_format?.json_schema?.name ?? '';

      if (schemaName === 'skill_match') {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    matched_skills: [
                      { jd_term: 'python', source_fact_ids: ['skl_002'] },
                      { jd_term: 'fastapi', source_fact_ids: ['skl_003'] },
                    ],
                    missing_skills: [
                      { term: 'kubernetes', requirement_level: 'required', reason: 'Not in resume' },
                    ],
                    prioritized_project_ids: ['prj_01'],
                  }),
                },
              },
            ],
          }),
          { status: 200 }
        );
      }

      if (schemaName === 'summary_output') {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  // Clean grounded summary
                  content: JSON.stringify({
                    text: 'Backend engineer skilled in Python and FastAPI building reliable REST APIs.',
                    source_fact_ids: ['sum_001', 'skl_002', 'skl_003'],
                  }),
                },
              },
            ],
          }),
          { status: 200 }
        );
      }

      if (schemaName === 'bullet_optimize' || schemaName === 'bullet_repair') {
        // Stubbornly hallucinates Kubernetes + 99% on BOTH initial & repair calls -> MUST auto-revert!
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    bullets: [
                      {
                        text: 'Deployed Kubernetes clusters improving speed by 99%.',
                        source_fact_ids: ['exp_01_b01'],
                        matched_jd_terms: ['kubernetes'],
                        change_type: 'rephrased',
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200 }
        );
      }

      if (schemaName === 'project_bullet_optimize') {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    bullets: [
                      {
                        text: 'Built an in-memory cache in Python.',
                        source_fact_ids: ['prj_01_b01'],
                        matched_jd_terms: ['python'],
                        change_type: 'unchanged',
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200 }
        );
      }

      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  readability_notes: ['Concise action-oriented summary.'],
                  suggestions: ['Consider quantifying unit test coverage if known.'],
                }),
              },
            },
          ],
        }),
        { status: 200 }
      );
    });

    const result = await customizeResumePipeline({
      profile,
      jd,
      apiProfile: makeApiProfile(),
      apiKey: 'sk-test',
      piiRedactionEnabled: true,
      includeQualityReview: true,
      llmOptions: { fetchImpl: mockFetch, sleepImpl: async () => {} },
    });

    expect(result.mode).toBe('ai');
    expect(result.repairCount).toBe(2);
    expect(result.revertedPaths).toContain('experience[0].bullets[0].text');
    // Stubborn hallucination MUST NOT survive in final text!
    expect(result.customized.experience[0].bullets[0].text).not.toContain('Kubernetes');
    expect(result.customized.experience[0].bullets[0].text).not.toContain('99%');
    expect(result.factReport.status).toBe('pass');
    expect(result.qualityNotes.length).toBeGreaterThan(0);
    // Immutable metadata preserved
    expect(result.customized.experience[0].company).toBe('Acme Corp');
    expect(result.customized.experience[0].start_date_raw).toBe('Jan 2022');
    expect(sentBodies.length).toBeGreaterThan(3);
  });
});
