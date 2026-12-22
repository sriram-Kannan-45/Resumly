import { describe, expect, it } from 'vitest';
import { redactPii, restorePii, restorePiiDeep } from '../src/core/privacy/piiRedactor';

describe('piiRedactor', () => {
  it('masks name, email, phone, and social URLs and restores cleanly', () => {
    const raw = `Asha Verma
asha.verma@example.com | +91 98765 43210 | linkedin.com/in/ashaverma
Software Engineer (2022 - 2025) improved latency by 35%.`;

    const res = redactPii(raw, { candidateName: 'Asha Verma' });
    expect(res.redactedText).not.toContain('Asha Verma');
    expect(res.redactedText).not.toContain('asha.verma@example.com');
    expect(res.redactedText).not.toContain('98765 43210');
    expect(res.redactedText).not.toContain('linkedin.com/in/ashaverma');
    // Years and metrics MUST stay intact!
    expect(res.redactedText).toContain('2022 - 2025');
    expect(res.redactedText).toContain('35%');

    const restored = restorePii(res.redactedText, res.tokenMap);
    expect(restored).toBe(raw);
  });

  it('restores nested JSON objects deeply', () => {
    const { redactedText, tokenMap } = redactPii('Contact Alice at alice@test.org', { candidateName: 'Alice' });
    expect(redactedText).toBe('Contact {{CANDIDATE_NAME_1}} at {{EMAIL_1}}');
    const restored = restorePiiDeep({ a: ['{{EMAIL_1}}'], nested: { s: '{{CANDIDATE_NAME_1}}' } }, tokenMap);
    expect(restored).toEqual({ a: ['alice@test.org'], nested: { s: 'Alice' } });
  });
});
