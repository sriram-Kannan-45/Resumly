import { PDFDocument } from 'pdf-lib';
import { parseDocxBytes } from '../parser/resumeParser';
import type { CandidateProfile, CustomizedResume } from '../schemas';

export interface RoundTripResult {
  format: 'docx' | 'pdf';
  roundTripOk: boolean;
  tokenPreservationPct: number;
  emailPreserved: boolean;
  hasLayoutWarnings: boolean;
  findings: string[];
}

function tokenizeWords(text: string): string[] {
  return [...new Set((text.toLowerCase().match(/[a-z0-9+#]{2,}/g) ?? []))];
}

function expectedTokens(profile: CandidateProfile, customized: CustomizedResume): { tokens: string[]; email: string | null } {
  const parts = [
    profile.contact.full_name,
    profile.contact.email ?? '',
    customized.summary.text,
    ...customized.skills_ordered.map((s) => s.name),
    ...customized.experience.flatMap((e) => [e.company, ...e.bullets.map((b) => b.text)]),
    ...customized.projects.flatMap((p) => [p.name, ...p.bullets.map((b) => b.text)]),
    ...customized.education.map((ed) => ed.institution),
    ...customized.certifications.map((c) => c.name),
  ];
  return {
    tokens: tokenizeWords(parts.join(' ')),
    email: profile.contact.email ? profile.contact.email.toLowerCase() : null,
  };
}

/**
 * Re-parses exported DOCX bytes through our own OOXML parser to verify
 * ATS readability, zero floating text boxes, and token preservation.
 */
export async function verifyDocxRoundTrip(
  docxBytes: Uint8Array,
  profile: CandidateProfile,
  customized: CustomizedResume
): Promise<RoundTripResult> {
  const buf = docxBytes.buffer.slice(docxBytes.byteOffset, docxBytes.byteOffset + docxBytes.byteLength) as ArrayBuffer;
  const parsed = await parseDocxBytes(buf);
  const extractedLower = parsed.text.toLowerCase();
  const { tokens, email } = expectedTokens(profile, customized);
  const found = tokens.filter((t) => extractedLower.includes(t));
  const pct = tokens.length > 0 ? Math.round((found.length / tokens.length) * 100) : 100;
  const emailPreserved = email ? extractedLower.includes(email) : true;
  const hasLayoutWarnings = parsed.warnings.length > 0;
  const findings: string[] = [...parsed.warnings];
  if (!emailPreserved) findings.push('Candidate email was not recovered in round-trip DOCX parse.');
  if (pct < 95) findings.push(`Only ${pct}% of resume tokens recovered on round-trip check.`);

  return {
    format: 'docx',
    roundTripOk: pct >= 95 && emailPreserved && !hasLayoutWarnings,
    tokenPreservationPct: pct,
    emailPreserved,
    hasLayoutWarnings,
    findings,
  };
}

async function inflateDeflateBytes(compressed: Uint8Array): Promise<string | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const copy = new Uint8Array(compressed.byteLength);
    copy.set(compressed);
    const ds = new DecompressionStream('deflate');
    const stream = new Blob([copy]).stream().pipeThrough(ds);
    const buf = await new Response(stream).arrayBuffer();
    return new TextDecoder('latin1').decode(buf);
  } catch {
    return null;
  }
}

function decodePdfTextOperators(streamText: string): string {
  const parts: string[] = [];
  // Match literal strings (...) and hex strings <...> followed by Tj or inside TJ arrays
  const hexRe = /<([0-9A-Fa-f\s]+)>/g;
  let m: RegExpExecArray | null;
  while ((m = hexRe.exec(streamText)) !== null) {
    const hex = m[1].replace(/\s+/g, '');
    if (hex.length >= 2 && hex.length % 2 === 0) {
      let str = '';
      for (let i = 0; i < hex.length; i += 2) {
        const code = parseInt(hex.slice(i, i + 2), 16);
        if (code >= 32 && code <= 126) str += String.fromCharCode(code);
      }
      if (str) parts.push(str);
    }
  }
  const litRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
  while ((m = litRe.exec(streamText)) !== null) {
    parts.push(m[1].replace(/\\([()\\])/g, '$1'));
  }
  return parts.join(' ');
}

async function extractTextFromPdfStreams(pdfBytes: Uint8Array): Promise<string> {
  const raw = new TextDecoder('latin1').decode(pdfBytes);
  const chunks: string[] = [];
  let cursor = 0;
  const startMarker = 'stream';
  const endMarker = 'endstream';

  while (true) {
    const sIdx = raw.indexOf(startMarker, cursor);
    if (sIdx === -1) break;
    let dataStart = sIdx + startMarker.length;
    if (raw[dataStart] === '\r' && raw[dataStart + 1] === '\n') dataStart += 2;
    else if (raw[dataStart] === '\n' || raw[dataStart] === '\r') dataStart += 1;
    const eIdx = raw.indexOf(endMarker, dataStart);
    if (eIdx === -1) break;
    let dataEnd = eIdx;
    while (dataEnd > dataStart && (raw[dataEnd - 1] === '\n' || raw[dataEnd - 1] === '\r')) {
      dataEnd--;
    }

    const slice = pdfBytes.slice(dataStart, dataEnd);
    const inflated = await inflateDeflateBytes(slice);
    const content = inflated ?? raw.slice(dataStart, dataEnd);
    if (content.includes('Tj') || content.includes('TJ')) {
      chunks.push(decodePdfTextOperators(content));
    }
    cursor = eIdx + endMarker.length;
  }
  return chunks.join(' ');
}

/**
 * Real PDF integrity & round-trip text check via pdf-lib + Web DecompressionStream
 * (works identically offline in browsers and Node with zero extra dependencies).
 */
export async function verifyPdfBasicIntegrity(
  pdfBytes: Uint8Array,
  profile: CandidateProfile,
  customized: CustomizedResume
): Promise<RoundTripResult> {
  const header = new TextDecoder('ascii').decode(pdfBytes.slice(0, 5));
  const findings: string[] = [];
  if (header !== '%PDF-') {
    return {
      format: 'pdf',
      roundTripOk: false,
      tokenPreservationPct: 0,
      emailPreserved: false,
      hasLayoutWarnings: true,
      findings: ['Invalid PDF header bytes.'],
    };
  }

  let pageCount = 0;
  try {
    const loaded = await PDFDocument.load(pdfBytes);
    pageCount = loaded.getPageCount();
  } catch (err) {
    return {
      format: 'pdf',
      roundTripOk: false,
      tokenPreservationPct: 0,
      emailPreserved: false,
      hasLayoutWarnings: true,
      findings: [`PDF could not be re-opened cleanly: ${(err as Error).message}`],
    };
  }

  const raw = new TextDecoder('latin1').decode(pdfBytes);
  const hasFont = pageCount >= 1 && raw.includes('/Font');
  const extractedLower = (await extractTextFromPdfStreams(pdfBytes)).toLowerCase();
  const { tokens, email } = expectedTokens(profile, customized);
  const found = tokens.filter((t) => extractedLower.includes(t));
  const pct = tokens.length > 0 ? Math.round((found.length / tokens.length) * 100) : 100;
  const emailPreserved = email ? extractedLower.includes(email) : true;
  const sizeOk = pdfBytes.byteLength > 500;

  if (!hasFont) findings.push('PDF appears to lack standard embedded font definitions.');
  if (!emailPreserved) findings.push('Candidate email was not recovered from PDF content streams.');
  if (pct < 90) findings.push(`Only ${pct}% of resume tokens recovered from PDF text streams.`);
  if (!sizeOk) findings.push('PDF byte size is unexpectedly small.');

  return {
    format: 'pdf',
    roundTripOk: hasFont && sizeOk && pageCount >= 1 && emailPreserved && pct >= 90,
    tokenPreservationPct: pct,
    emailPreserved,
    hasLayoutWarnings: !hasFont,
    findings,
  };
}
