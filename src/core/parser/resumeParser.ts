import { XMLParser } from 'fast-xml-parser';
import JSZip from 'jszip';
import type { CandidateProfile } from '../schemas';
import { sortSpansForReadingOrder, type TextSpan } from './layoutSort';

const MAX_FILE_BYTES = 15 * 1024 * 1024; // 15 MB upload cap
const MAX_DOCX_ENTRIES = 500;
const MAX_DOCX_UNCOMPRESSED_BYTES = 40 * 1024 * 1024; // 40 MB zip-bomb cap
const MAX_PDF_PAGES = 15;

export interface ParsedResumeResult {
  profile: CandidateProfile;
  warnings: string[];
}

const SECTION_HEADERS: Record<string, 'summary' | 'skills' | 'experience' | 'projects' | 'education' | 'certifications'> = {
  summary: 'summary',
  'professional summary': 'summary',
  profile: 'summary',
  objective: 'summary',
  about: 'summary',
  skills: 'skills',
  'technical skills': 'skills',
  'core competencies': 'skills',
  technologies: 'skills',
  experience: 'experience',
  'work experience': 'experience',
  'professional experience': 'experience',
  employment: 'experience',
  'employment history': 'experience',
  internships: 'experience',
  projects: 'projects',
  'personal projects': 'projects',
  'academic projects': 'projects',
  'key projects': 'projects',
  education: 'education',
  'academic background': 'education',
  certifications: 'certifications',
  certificates: 'certifications',
  licenses: 'certifications',
  'licenses & certifications': 'certifications',
};

const METRIC_RE = /(?:\$|€|£|₹)?\d+(?:,\d{3})*(?:\.\d+)?%?(?:\+|\s?(?:x|X|k|K|m|M|b|B|yrs?|years?|ms|s|sec|rps|users?))?\b/g;

export function extractMetrics(text: string): string[] {
  const matches = text.match(METRIC_RE) ?? [];
  return [...new Set(matches.map((m) => m.trim()).filter((m) => /\d/.test(m)))];
}

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  if (!globalThis.crypto?.subtle) return '';
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function collectXmlText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectXmlText).join('');
  if (node && typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    if ('w:t' in obj) return collectXmlText(obj['w:t']);
    if ('#text' in obj) return String(obj['#text']);
    return Object.values(obj).map(collectXmlText).join('');
  }
  return '';
}

function extractParagraphsFromDocxNode(node: unknown, out: string[], flags: { hasTextBox: boolean }): void {
  if (!node) return;
  if (Array.isArray(node)) {
    for (const item of node) extractParagraphsFromDocxNode(item, out, flags);
    return;
  }
  if (typeof node !== 'object') return;
  const obj = node as Record<string, unknown>;

  if ('w:txbxContent' in obj) {
    flags.hasTextBox = true;
  }

  if ('w:p' in obj) {
    const paras = Array.isArray(obj['w:p']) ? obj['w:p'] : [obj['w:p']];
    for (const p of paras) {
      const text = collectXmlText(p).replace(/\s+/g, ' ').trim();
      if (text) out.push(text);
    }
  }

  for (const [key, val] of Object.entries(obj)) {
    if (key === 'w:p' || key === 'w:t') continue;
    extractParagraphsFromDocxNode(val, out, flags);
  }
}

export async function parseDocxBytes(bytes: ArrayBuffer): Promise<{ text: string; warnings: string[] }> {
  if (bytes.byteLength > MAX_FILE_BYTES) {
    throw new Error('DOCX file exceeds 15 MB limit.');
  }

  const zip = await JSZip.loadAsync(bytes);
  const entryNames = Object.keys(zip.files);
  if (entryNames.length > MAX_DOCX_ENTRIES) {
    throw new Error('ZIP_LIMIT_EXCEEDED: DOCX contains too many entries.');
  }

  let totalUncompressed = 0;
  for (const name of entryNames) {
    const entry = zip.files[name];
    // Reject path traversal
    if (name.includes('..') || name.startsWith('/')) {
      throw new Error('ZIP_LIMIT_EXCEEDED: Unsafe file path inside DOCX archive.');
    }
    const data = entry as unknown as { _data?: { uncompressedSize?: number } };
    if (typeof data._data?.uncompressedSize === 'number') {
      totalUncompressed += data._data.uncompressedSize;
    }
  }
  if (totalUncompressed > MAX_DOCX_UNCOMPRESSED_BYTES) {
    throw new Error('ZIP_LIMIT_EXCEEDED: DOCX uncompressed content exceeds 40 MB safety cap.');
  }

  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('Invalid DOCX: missing word/document.xml.');
  }

  const warnings: string[] = [];
  const parser = new XMLParser({
    ignoreAttributes: false,
    removeNSPrefix: false,
    parseTagValue: false,
    processEntities: false, // XXE safety
  });

  const bodyXml = await docFile.async('string');
  const bodyObj = parser.parse(bodyXml);
  const bodyLines: string[] = [];
  const flags = { hasTextBox: false };
  extractParagraphsFromDocxNode(bodyObj, bodyLines, flags);

  if (flags.hasTextBox) {
    warnings.push('DOCX contains floating text boxes, which many ATS parsers skip or misread.');
  }
  if (bodyXml.includes('<w:tbl')) {
    warnings.push('DOCX contains tables; verify column reading order below.');
  }

  // Check headers/footers for contact info hidden outside body
  const headerFooterFiles = entryNames.filter((n) => /^word\/(header|footer)\d*\.xml$/i.test(n));
  const hfLines: string[] = [];
  for (const hfName of headerFooterFiles) {
    const hfEntry = zip.file(hfName);
    if (!hfEntry) continue;
    const hfXml = await hfEntry.async('string');
    const hfObj = parser.parse(hfXml);
    const extracted: string[] = [];
    extractParagraphsFromDocxNode(hfObj, extracted, { hasTextBox: false });
    hfLines.push(...extracted);
  }
  const hfJoined = hfLines.join(' ');
  const bodyJoined = bodyLines.join('\n');
  if (hfJoined && (/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(hfJoined) || /\d{3}[\s.-]\d{3}[\s.-]\d{4}/.test(hfJoined))) {
    warnings.push('Contact info detected in DOCX header/footer; move it into the main document body for better ATS compatibility.');
  }

  // Prepend header/footer lines so contact info stays in the header section instead of
  // leaking into the last parsed section (e.g. Skills or Education).
  return { text: [hfLines.join('\n'), bodyJoined].filter(Boolean).join('\n'), warnings };
}

export async function parsePdfBytes(bytes: ArrayBuffer): Promise<{ text: string; warnings: string[] }> {
  if (bytes.byteLength > MAX_FILE_BYTES) {
    throw new Error('PDF file exceeds 15 MB limit.');
  }

  const pdfjs = await import('pdfjs-dist');
  // Disable external worker fetches in offline/PWA contexts when possible via standard workerSrc
  if (typeof window !== 'undefined' && !pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url
    ).toString();
  }

  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(bytes) });
  const pdf = await loadingTask.promise;
  if (pdf.numPages > MAX_PDF_PAGES) {
    throw new Error(`PDF has ${pdf.numPages} pages; maximum supported is ${MAX_PDF_PAGES}.`);
  }

  const warnings: string[] = [];
  const pageTexts: string[] = [];
  let multiColumnCount = 0;

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const spans: TextSpan[] = [];

    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      const tr = item.transform as number[];
      const x = tr[4] ?? 0;
      const yBottom = tr[5] ?? 0;
      const h = Math.abs(item.height || tr[3] || 10);
      spans.push({
        text: item.str,
        x,
        y: viewport.height - yBottom - h,
        width: item.width || item.str.length * 5,
        height: h,
        fontSize: h,
      });
    }

    const sorted = sortSpansForReadingOrder(spans);
    if (sorted.multiColumnDetected) multiColumnCount++;
    pageTexts.push(sorted.text);
  }

  const fullText = pageTexts.join('\n\n').trim();
  if (multiColumnCount > 0) {
    warnings.push(
      `Multi-column PDF layout detected on ${multiColumnCount} page(s); review the extracted reading order.`
    );
  }
  const replacementCount = (fullText.match(/\uFFFD|\(cid:\d+\)/g) ?? []).length;
  if (fullText.length < 80) {
    warnings.push(
      'OCR_REQUIRED: Very little selectable text found. This PDF may be scanned/image-only — please paste text or upload a text-based PDF/DOCX.'
    );
  } else if (replacementCount > 5) {
    warnings.push('Garbled font glyphs detected; review extracted text carefully.');
  }

  return { text: fullText, warnings };
}

function normalizeHeadingKey(line: string): string {
  return line
    .replace(/^[\d.\s•\-–—]+/, '')
    .replace(/[:\s]+$/, '')
    .toLowerCase()
    .trim();
}

export function buildCandidateProfileFromText(params: {
  rawText: string;
  fileName: string;
  fileType: 'pdf' | 'docx' | 'txt' | 'manual';
  sha256?: string;
  extraWarnings?: string[];
}): CandidateProfile {
  const { rawText, fileName, fileType, sha256 = '', extraWarnings = [] } = params;
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const warnings = [...extraWarnings];
  const emailMatch = rawText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const phoneMatch = rawText.match(/(?<!\d)(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?\d{3,4}[\s.-]?\d{3,4}|\d{5}[\s.-]\d{5}|\d{3,4}[\s.-]\d{3}[\s.-]\d{4})(?!\d)/);
  const linkMatches = [...new Set(rawText.match(/(?:https?:\/\/|www\.)?(?:linkedin\.com|github\.com|gitlab\.com)\/[^\s,;)|>]+/gi) ?? [])];

  // Infer candidate name from first non-contact short line
  const firstCandidateName =
    lines.find((l) => l.length >= 3 && l.length <= 60 && !l.includes('@') && !/\d{5,}/.test(l) && !SECTION_HEADERS[normalizeHeadingKey(l)]) ?? '';

  const sectionBuckets: Record<string, string[]> = {
    header: [],
    summary: [],
    skills: [],
    experience: [],
    projects: [],
    education: [],
    certifications: [],
  };

  let activeSection = 'header';
  for (const line of lines) {
    const key = normalizeHeadingKey(line);
    const matched = SECTION_HEADERS[key];
    if (matched && line.length <= 40) {
      activeSection = matched;
      continue;
    }
    sectionBuckets[activeSection].push(line);
  }

  // Parse skills (split by comma, pipe, semicolon, bullets)
  const skills: CandidateProfile['skills'] = [];
  const seenSkills = new Set<string>();
  sectionBuckets.skills.forEach((line, idx) => {
    const cleanedLine = line.replace(/^[a-zA-Z\s/&]+:\s*/, ''); // drop category label e.g. "Languages:"
    const parts = cleanedLine
      .split(/[,|;•·]/)
      .map((s) => s.trim().replace(/^[-*]\s*/, ''))
      .filter((s) => s.length >= 1 && s.length <= 50);
    for (const part of parts) {
      const k = part.toLowerCase();
      if (seenSkills.has(k)) continue;
      seenSkills.add(k);
      skills.push({
        fact_id: `skl_${String(skills.length + 1).padStart(3, '0')}`,
        name: part,
        category: null,
        provenance: 'original_resume',
        source_span: `skills:line${idx + 1}`,
      });
    }
  });

  // Parse summary
  const summaryText = sectionBuckets.summary.join(' ').trim();
  const summary = summaryText
    ? { fact_id: 'sum_001', raw_text: summaryText, provenance: 'original_resume' as const }
    : null;

  // Parse experience bullets conservatively (preserves every line verbatim)
  const experience: CandidateProfile['experience'] = [];
  if (sectionBuckets.experience.length > 0) {
    let current = {
      fact_id: 'exp_01',
      company: sectionBuckets.experience[0],
      title: '',
      location: null as string | null,
      start_date_raw: null as string | null,
      end_date_raw: null as string | null,
      is_current: false,
      provenance: 'original_resume' as const,
      bullets: [] as CandidateProfile['experience'][number]['bullets'],
    };

    const DATE_RANGE_RE = /((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|\d{4})\s*[-–—to]+\s*((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|\d{4}|Present|Current)/i;

    for (let i = 0; i < sectionBuckets.experience.length; i++) {
      const line = sectionBuckets.experience[i];
      const isBullet = /^[•\-*▪◦]/.test(line);
      const dateMatch = line.match(DATE_RANGE_RE);

      if (!isBullet && dateMatch && i > 0 && current.bullets.length > 0) {
        experience.push(current);
        current = {
          fact_id: `exp_${String(experience.length + 1).padStart(2, '0')}`,
          company: line.replace(DATE_RANGE_RE, '').replace(/[|,–—-]+$/, '').trim() || line,
          title: '',
          location: null,
          start_date_raw: dateMatch[1],
          end_date_raw: dateMatch[2],
          is_current: /present|current/i.test(dateMatch[2]),
          provenance: 'original_resume',
          bullets: [],
        };
      } else if (i === 0 && dateMatch) {
        current.company = line.replace(DATE_RANGE_RE, '').replace(/[|,–—-]+$/, '').trim() || line;
        current.start_date_raw = dateMatch[1];
        current.end_date_raw = dateMatch[2];
        current.is_current = /present|current/i.test(dateMatch[2]);
      } else {
        const cleanBullet = line.replace(/^[•\-*▪◦]\s*/, '').trim();
        current.bullets.push({
          fact_id: `${current.fact_id}_b${String(current.bullets.length + 1).padStart(2, '0')}`,
          raw_text: cleanBullet,
          extracted_metrics: extractMetrics(cleanBullet),
          provenance: 'original_resume',
          source_span: `experience:line${i + 1}`,
        });
      }
    }
    experience.push(current);
  }

  // Parse projects
  const projects: CandidateProfile['projects'] = [];
  if (sectionBuckets.projects.length > 0) {
    projects.push({
      fact_id: 'prj_01',
      name: sectionBuckets.projects[0].replace(/^[•\-*]\s*/, '').slice(0, 80),
      date_raw: null,
      url: null,
      technologies: [],
      provenance: 'original_resume',
      bullets: sectionBuckets.projects.map((line, i) => {
        const text = line.replace(/^[•\-*▪◦]\s*/, '').trim();
        return {
          fact_id: `prj_01_b${String(i + 1).padStart(2, '0')}`,
          raw_text: text,
          extracted_metrics: extractMetrics(text),
          provenance: 'original_resume',
          source_span: `projects:line${i + 1}`,
        };
      }),
    });
  }

  // Parse education
  const education: CandidateProfile['education'] = sectionBuckets.education.map((line, idx) => ({
    fact_id: `edu_${String(idx + 1).padStart(2, '0')}`,
    institution: line,
    degree: line,
    field: null,
    start_date_raw: null,
    end_date_raw: (line.match(/\b(19|20)\d{2}\b/g) ?? []).at(-1) ?? null,
    gpa_raw: (line.match(/\b(?:GPA|CGPA)[:\s]*(\d\.\d{1,2})/i) ?? [])[1] ?? null,
    provenance: 'original_resume',
  }));

  // Parse certifications
  const certifications: CandidateProfile['certifications'] = sectionBuckets.certifications.map((line, idx) => ({
    fact_id: `crt_${String(idx + 1).padStart(2, '0')}`,
    name: line.replace(/^[•\-*▪◦]\s*/, '').trim(),
    issuer: null,
    date_raw: (line.match(/\b(19|20)\d{2}\b/) ?? [])[0] ?? null,
    provenance: 'original_resume',
  }));

  // Confidence heuristic
  let confidence = 1.0;
  if (rawText.length < 150) {
    confidence -= 0.45;
    warnings.push('Very short resume text extracted; verify document content.');
  }
  if (!emailMatch) {
    confidence -= 0.12;
    warnings.push('No email address detected.');
  }
  if (skills.length === 0 && experience.length === 0) {
    confidence -= 0.25;
    warnings.push('Standard headings (Skills / Experience) were not clearly recognized.');
  }
  if (warnings.some((w) => w.startsWith('OCR_REQUIRED'))) {
    confidence = Math.min(confidence, 0.25);
  }
  confidence = Math.max(0.1, Math.min(1, Number(confidence.toFixed(2))));

  return {
    schema_version: '1.0',
    profile_id: makeId('prof'),
    label: fileName ? fileName.replace(/\.(pdf|docx|txt)$/i, '') : 'Master Resume',
    source_file_name: fileName,
    source_file_type: fileType,
    source_sha256: sha256,
    raw_text: rawText,
    extraction_confidence: confidence,
    extraction_warnings: warnings,
    contact: {
      full_name: firstCandidateName,
      email: emailMatch ? emailMatch[0] : null,
      phone: phoneMatch ? phoneMatch[0] : null,
      location: null,
      links: linkMatches.map((url, idx) => ({
        fact_id: `lnk_${String(idx + 1).padStart(2, '0')}`,
        label: /github/i.test(url) ? 'GitHub' : /linkedin/i.test(url) ? 'LinkedIn' : 'Link',
        url,
        provenance: 'original_resume',
      })),
    },
    summary,
    skills,
    experience,
    projects,
    education,
    certifications,
    updated_at: new Date().toISOString(),
  };
}

export async function parseResumeFile(file: File): Promise<ParsedResumeResult> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('File exceeds the 15 MB safety limit.');
  }
  const bytes = await file.arrayBuffer();
  const sha = await sha256Hex(bytes);
  const lower = file.name.toLowerCase();

  let rawText = '';
  let warnings: string[] = [];
  let fileType: 'pdf' | 'docx' | 'txt' = 'txt';

  if (lower.endsWith('.docx')) {
    fileType = 'docx';
    const res = await parseDocxBytes(bytes);
    rawText = res.text;
    warnings = res.warnings;
  } else if (lower.endsWith('.pdf')) {
    fileType = 'pdf';
    const res = await parsePdfBytes(bytes);
    rawText = res.text;
    warnings = res.warnings;
  } else if (lower.endsWith('.txt') || file.type === 'text/plain') {
    fileType = 'txt';
    rawText = new TextDecoder('utf-8').decode(bytes);
  } else {
    throw new Error('Unsupported format. Please upload a .pdf, .docx, or .txt file.');
  }

  const profile = buildCandidateProfileFromText({
    rawText,
    fileName: file.name,
    fileType,
    sha256: sha,
    extraWarnings: warnings,
  });

  return { profile, warnings: profile.extraction_warnings };
}
