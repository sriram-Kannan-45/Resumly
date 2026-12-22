import { PDFDocument, rgb, StandardFonts, type PDFFont } from 'pdf-lib';
import type { CandidateProfile, CustomizedResume } from '../schemas';
import { getTemplateById } from '../templates/catalog';

/**
 * Replaces characters outside WinAnsi encoding so pdf-lib standard fonts never crash
 * on real-world resumes containing dashes, arrows, smart quotes, or currency symbols.
 */
export function sanitizeForWinAnsi(input: string): string {
  return input
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/\u2192/g, '->')
    .replace(/\u20B9/g, 'INR ')
    .replace(/\u20AC/g, 'EUR ')
    .replace(/[^\x20-\x7E\xA1-\xFF]/g, '');
}

function hexToRgb(hex: string) {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return rgb(r, g, b);
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const safe = sanitizeForWinAnsi(text).replace(/\s+/g, ' ').trim();
  if (!safe) return [];
  const words = safe.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Generates an ATS-friendly single-column PDF with real selectable text,
 * automatic multi-page flow, embedded standard fonts, and clean metadata.
 */
export async function generatePdfBytes(
  profile: CandidateProfile,
  customized: CustomizedResume,
  templateId = 'modern-sans'
): Promise<Uint8Array> {
  const tmpl = getTemplateById(templateId);
  const pdf = await PDFDocument.create();
  pdf.setTitle(sanitizeForWinAnsi(`${profile.contact.full_name || 'Resume'} - Resume`));
  pdf.setAuthor(sanitizeForWinAnsi(profile.contact.full_name || 'Candidate'));
  pdf.setCreator('Resumly (AutoApply AI)');

  const fontRegular = await pdf.embedFont(
    tmpl.pdfFontFamily === 'serif' ? StandardFonts.TimesRoman : StandardFonts.Helvetica
  );
  const fontBold = await pdf.embedFont(
    tmpl.pdfFontFamily === 'serif' ? StandardFonts.TimesRomanBold : StandardFonts.HelveticaBold
  );

  const pageWidth = 612; // US Letter
  const pageHeight = 792;
  const margin = tmpl.marginPt;
  const contentWidth = pageWidth - margin * 2;
  const accent = hexToRgb(tmpl.accentHex);
  const dark = rgb(0.08, 0.1, 0.15);
  const muted = rgb(0.32, 0.37, 0.45);

  let page = pdf.addPage([pageWidth, pageHeight]);
  let cursorY = pageHeight - margin;

  const ensureSpace = (needed: number) => {
    if (cursorY - needed < margin) {
      page = pdf.addPage([pageWidth, pageHeight]);
      cursorY = pageHeight - margin;
    }
  };

  const drawWrapped = (
    text: string,
    opts: { font: PDFFont; size: number; color: ReturnType<typeof rgb>; indent?: number; lineGap?: number; spaceAfter?: number }
  ) => {
    const indent = opts.indent ?? 0;
    const lineHeight = opts.size + (opts.lineGap ?? 3.5);
    const lines = wrapText(text, opts.font, opts.size, contentWidth - indent);
    for (const line of lines) {
      ensureSpace(lineHeight);
      page.drawText(line, {
        x: margin + indent,
        y: cursorY - opts.size,
        size: opts.size,
        font: opts.font,
        color: opts.color,
      });
      cursorY -= lineHeight;
    }
    cursorY -= opts.spaceAfter ?? 0;
  };

  const drawSectionHeading = (title: string) => {
    cursorY -= 8;
    ensureSpace(26);
    const label = sanitizeForWinAnsi(title.toUpperCase());
    page.drawText(label, {
      x: margin,
      y: cursorY - tmpl.headingSizePt,
      size: tmpl.headingSizePt,
      font: fontBold,
      color: accent,
    });
    cursorY -= tmpl.headingSizePt + 3;
    page.drawLine({
      start: { x: margin, y: cursorY },
      end: { x: pageWidth - margin, y: cursorY },
      thickness: 0.9,
      color: accent,
    });
    cursorY -= 7;
  };

  // Name & Contact Block (main body, selectable text)
  drawWrapped(profile.contact.full_name || 'Candidate Name', {
    font: fontBold,
    size: tmpl.nameSizePt,
    color: accent,
    lineGap: 2,
    spaceAfter: 2,
  });

  const contactLine = [
    profile.contact.email,
    profile.contact.phone,
    profile.contact.location,
    ...profile.contact.links.map((l) => l.url),
  ]
    .filter(Boolean)
    .join('  |  ');

  if (contactLine) {
    drawWrapped(contactLine, {
      font: fontRegular,
      size: Math.max(8.5, tmpl.bodySizePt - 0.5),
      color: muted,
      spaceAfter: 6,
    });
  }

  for (const section of tmpl.sectionOrder) {
    if (section === 'summary' && customized.summary.text.trim()) {
      drawSectionHeading('Summary');
      drawWrapped(customized.summary.text, {
        font: fontRegular,
        size: tmpl.bodySizePt,
        color: dark,
        spaceAfter: 4,
      });
    }

    if (section === 'skills' && customized.skills_ordered.length > 0) {
      drawSectionHeading('Skills');
      drawWrapped(customized.skills_ordered.map((s) => s.name).join(', '), {
        font: fontRegular,
        size: tmpl.bodySizePt,
        color: dark,
        spaceAfter: 4,
      });
    }

    if (section === 'experience' && customized.experience.length > 0) {
      drawSectionHeading('Experience');
      for (const exp of customized.experience) {
        const header = exp.title ? `${exp.title} - ${exp.company}` : exp.company;
        const dates = [exp.start_date_raw, exp.end_date_raw].filter(Boolean).join(' - ');
        ensureSpace(20);
        const safeHeader = sanitizeForWinAnsi(header);
        page.drawText(safeHeader, {
          x: margin,
          y: cursorY - (tmpl.bodySizePt + 0.5),
          size: tmpl.bodySizePt + 0.5,
          font: fontBold,
          color: dark,
        });
        if (dates) {
          const safeDates = sanitizeForWinAnsi(dates);
          const dateW = fontRegular.widthOfTextAtSize(safeDates, tmpl.bodySizePt - 0.5);
          page.drawText(safeDates, {
            x: Math.max(margin + fontBold.widthOfTextAtSize(safeHeader, tmpl.bodySizePt + 0.5) + 12, pageWidth - margin - dateW),
            y: cursorY - (tmpl.bodySizePt + 0.5),
            size: tmpl.bodySizePt - 0.5,
            font: fontRegular,
            color: muted,
          });
        }
        cursorY -= tmpl.bodySizePt + 5;

        for (const b of exp.bullets) {
          drawWrapped(`- ${b.text}`, {
            font: fontRegular,
            size: tmpl.bodySizePt,
            color: dark,
            indent: 10,
            spaceAfter: 2,
          });
        }
        cursorY -= 3;
      }
    }

    if (section === 'projects' && customized.projects.length > 0) {
      drawSectionHeading('Projects');
      for (const prj of customized.projects) {
        const title = prj.technologies.length > 0 ? `${prj.name} (${prj.technologies.join(', ')})` : prj.name;
        drawWrapped(title, {
          font: fontBold,
          size: tmpl.bodySizePt + 0.5,
          color: dark,
          spaceAfter: 1,
        });
        for (const b of prj.bullets) {
          drawWrapped(`- ${b.text}`, {
            font: fontRegular,
            size: tmpl.bodySizePt,
            color: dark,
            indent: 10,
            spaceAfter: 2,
          });
        }
        cursorY -= 3;
      }
    }

    if (section === 'education' && customized.education.length > 0) {
      drawSectionHeading('Education');
      for (const ed of customized.education) {
        const line = ed.degree && ed.degree !== ed.institution ? `${ed.degree}, ${ed.institution}` : ed.institution;
        drawWrapped(line, {
          font: fontRegular,
          size: tmpl.bodySizePt,
          color: dark,
          spaceAfter: 3,
        });
      }
    }

    if (section === 'certifications' && customized.certifications.length > 0) {
      drawSectionHeading('Certifications');
      for (const c of customized.certifications) {
        drawWrapped(`- ${[c.name, c.issuer, c.date_raw].filter(Boolean).join(' - ')}`, {
          font: fontRegular,
          size: tmpl.bodySizePt,
          color: dark,
          indent: 10,
          spaceAfter: 2,
        });
      }
    }
  }

  // Disable compressed object streams for maximum compatibility with older ATS PDF parsers.
  return await pdf.save({ useObjectStreams: false });
}
