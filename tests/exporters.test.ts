import { describe, expect, it } from 'vitest';
import { customizeResumeDeterministic } from '../src/core/customizer/pipeline';
import { analyzeJobDescriptionDeterministic } from '../src/core/ats/atsAnalyzer';
import { generateDocxBytes } from '../src/core/export/docxExporter';
import { generatePdfBytes, sanitizeForWinAnsi } from '../src/core/export/pdfExporter';
import { verifyDocxRoundTrip, verifyPdfBasicIntegrity } from '../src/core/export/roundTripCheck';
import { buildCandidateProfileFromText } from '../src/core/parser/resumeParser';
import { RESUME_TEMPLATES } from '../src/core/templates/catalog';

const PROFILE = buildCandidateProfileFromText({
  rawText: `Asha Verma
asha.verma@example.com | +91 98765 43210 | linkedin.com/in/ashaverma
Summary
Backend engineer specializing in Python, FastAPI, and PostgreSQL — focused on reliability → 99.9% uptime.
Skills
Python, FastAPI, PostgreSQL, Docker
Experience
Acme Corp Jan 2022 - Present
- Built REST APIs serving 500 requests per second with budget savings of ₹50000.
Projects
FastCache
- Built a Python cache handling 1000 ops/sec.
Education
B.Tech Computer Science 2021
Certifications
Docker Fundamentals 2023`,
  fileName: 'asha.txt',
  fileType: 'txt',
});

const JD = analyzeJobDescriptionDeterministic(`Python Engineer
Required
Python, FastAPI, PostgreSQL, Docker`);

const CUSTOMIZED = customizeResumeDeterministic(PROFILE, JD).customized;

describe('exporters & round-trip verification (Sprint 3)', () => {
  it('sanitizes non-WinAnsi symbols safely for standard PDF fonts', () => {
    expect(sanitizeForWinAnsi('“Hi” — A → B • ₹500')).toBe('"Hi" - A -> B * INR 500');
  });

  it('generates ATS-safe DOCX for all 4 templates and passes round-trip parse check', async () => {
    for (const tmpl of RESUME_TEMPLATES) {
      const bytes = await generateDocxBytes(PROFILE, CUSTOMIZED, tmpl.id);
      expect(bytes.byteLength).toBeGreaterThan(2000);
      const check = await verifyDocxRoundTrip(bytes, PROFILE, CUSTOMIZED);
      expect(check.tokenPreservationPct, `${tmpl.id} token %`).toBeGreaterThanOrEqual(95);
      expect(check.emailPreserved, `${tmpl.id} email`).toBe(true);
      expect(check.hasLayoutWarnings, `${tmpl.id} no tables/textboxes`).toBe(false);
      expect(check.roundTripOk, `${tmpl.id} roundTripOk`).toBe(true);
    }
  });

  it('generates valid selectable-text PDF for all 4 templates even with Unicode symbols', async () => {
    for (const tmpl of RESUME_TEMPLATES) {
      const bytes = await generatePdfBytes(PROFILE, CUSTOMIZED, tmpl.id);
      expect(bytes.byteLength).toBeGreaterThan(1000);
      const check = await verifyPdfBasicIntegrity(bytes, PROFILE, CUSTOMIZED);
      expect(check.emailPreserved, `${tmpl.id} PDF email`).toBe(true);
      expect(check.tokenPreservationPct, `${tmpl.id} PDF token %`).toBeGreaterThanOrEqual(90);
      expect(check.roundTripOk, `${tmpl.id} PDF integrity`).toBe(true);
    }
  });
});
