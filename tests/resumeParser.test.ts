import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { sortSpansForReadingOrder } from '../src/core/parser/layoutSort';
import { buildCandidateProfileFromText, parseDocxBytes } from '../src/core/parser/resumeParser';

describe('resumeParser & layoutSort', () => {
  it('parses a valid in-memory DOCX and flags header contact info + tables', async () => {
    const zip = new JSZip();
    zip.file(
      'word/document.xml',
      `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:t>Kiran Rao</w:t></w:r></w:p>
          <w:p><w:r><w:t>Skills</w:t></w:r></w:p>
          <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Python, TypeScript, SQL</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
        </w:body>
      </w:document>`
    );
    zip.file(
      'word/header1.xml',
      `<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>kiran@example.com</w:t></w:r></w:p></w:hdr>`
    );
    const bytes = await zip.generateAsync({ type: 'arraybuffer' });
    const parsed = await parseDocxBytes(bytes);
    expect(parsed.text).toContain('Kiran Rao');
    expect(parsed.text).toContain('Python, TypeScript, SQL');
    expect(parsed.warnings.some((w) => /table/i.test(w))).toBe(true);
    expect(parsed.warnings.some((w) => /header\/footer/i.test(w))).toBe(true);

    const profile = buildCandidateProfileFromText({
      rawText: parsed.text,
      fileName: 'kiran.docx',
      fileType: 'docx',
      extraWarnings: parsed.warnings,
    });
    expect(profile.skills.map((s) => s.name)).toEqual(['Python', 'TypeScript', 'SQL']);
    expect(profile.contact.email).toBe('kiran@example.com');
  });

  it('rejects path-traversal entries inside DOCX archive', async () => {
    const zip = new JSZip();
    zip.file('../evil.txt', 'bad');
    zip.file('word/document.xml', '<w:document/>');
    const bytes = await zip.generateAsync({ type: 'arraybuffer' });
    await expect(parseDocxBytes(bytes)).rejects.toThrow(/ZIP_LIMIT_EXCEEDED/);
  });

  it('reconstructs two-column PDF spans in column-by-column reading order', () => {
    const spans = [
      // Full-width top header
      { text: 'JANE DOE - ENGINEER', x: 40, y: 20, width: 480, height: 18 },
      // Left column
      { text: 'SKILLS', x: 40, y: 80, width: 120, height: 12 },
      { text: 'Python', x: 40, y: 100, width: 100, height: 10 },
      { text: 'SQL', x: 40, y: 120, width: 100, height: 10 },
      { text: 'Docker', x: 40, y: 140, width: 100, height: 10 },
      // Right column (separated by wide horizontal gutter)
      { text: 'EXPERIENCE', x: 260, y: 80, width: 180, height: 12 },
      { text: 'Acme Corp', x: 260, y: 100, width: 180, height: 10 },
      { text: 'Built APIs', x: 260, y: 120, width: 180, height: 10 },
      { text: 'Scaled Redis', x: 260, y: 140, width: 180, height: 10 },
    ];
    const sorted = sortSpansForReadingOrder(spans);
    expect(sorted.multiColumnDetected).toBe(true);
    expect(sorted.lines[0]).toBe('JANE DOE - ENGINEER');
    expect(sorted.lines.indexOf('Docker')).toBeLessThan(sorted.lines.indexOf('EXPERIENCE'));
  });
});
