import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TabStopPosition,
  TabStopType,
  TextRun,
} from 'docx';
import type { CandidateProfile, CustomizedResume } from '../schemas';
import { getTemplateById } from '../templates/catalog';

/**
 * Generates an ATS-friendly single-column DOCX document:
 * - True semantic headings (Heading 1 for Name, Heading 2 for sections)
 * - Contact details inside the main document body (never hidden in headers/footers)
 * - Right-aligned dates via tab stops (zero layout tables, zero floating text boxes)
 * - Standard Unicode bullet list flow
 */
export async function generateDocxBytes(
  profile: CandidateProfile,
  customized: CustomizedResume,
  templateId = 'modern-sans'
): Promise<Uint8Array> {
  const tmpl = getTemplateById(templateId);
  const children: Paragraph[] = [];
  const ptToHalfPt = (pt: number) => Math.round(pt * 2);
  const ptToTwip = (pt: number) => Math.round(pt * 20);

  // Header block (in body — ATS-safe!)
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      alignment: AlignmentType.LEFT,
      spacing: { after: 60 },
      children: [
        new TextRun({
          text: profile.contact.full_name || 'Candidate Name',
          bold: true,
          font: tmpl.docxFont,
          size: ptToHalfPt(tmpl.nameSizePt),
          color: tmpl.accentHex,
        }),
      ],
    })
  );

  const contactLine = [
    profile.contact.email,
    profile.contact.phone,
    profile.contact.location,
    ...profile.contact.links.map((l) => l.url),
  ]
    .filter(Boolean)
    .join('  |  ');

  if (contactLine) {
    children.push(
      new Paragraph({
        spacing: { after: 160 },
        children: [
          new TextRun({
            text: contactLine,
            font: tmpl.docxFont,
            size: ptToHalfPt(Math.max(9, tmpl.bodySizePt - 0.5)),
            color: '334155',
          }),
        ],
      })
    );
  }

  const addSectionHeading = (title: string) => {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 180, after: 80 },
        border: {
          bottom: { color: tmpl.accentHex, size: 6, style: BorderStyle.SINGLE, space: 2 },
        },
        children: [
          new TextRun({
            text: title.toUpperCase(),
            bold: true,
            font: tmpl.docxFont,
            size: ptToHalfPt(tmpl.headingSizePt),
            color: tmpl.accentHex,
          }),
        ],
      })
    );
  };

  for (const section of tmpl.sectionOrder) {
    if (section === 'summary' && customized.summary.text.trim()) {
      addSectionHeading('Summary');
      children.push(
        new Paragraph({
          spacing: { after: 100 },
          children: [
            new TextRun({
              text: customized.summary.text.trim(),
              font: tmpl.docxFont,
              size: ptToHalfPt(tmpl.bodySizePt),
            }),
          ],
        })
      );
    }

    if (section === 'skills' && customized.skills_ordered.length > 0) {
      addSectionHeading('Skills');
      children.push(
        new Paragraph({
          spacing: { after: 100 },
          children: [
            new TextRun({
              text: customized.skills_ordered.map((s) => s.name).join(', '),
              font: tmpl.docxFont,
              size: ptToHalfPt(tmpl.bodySizePt),
            }),
          ],
        })
      );
    }

    if (section === 'experience' && customized.experience.length > 0) {
      addSectionHeading('Experience');
      for (const exp of customized.experience) {
        const dateRange = [exp.start_date_raw, exp.end_date_raw].filter(Boolean).join(' - ');
        const roleHeader = exp.title ? `${exp.title} — ${exp.company}` : exp.company;
        children.push(
          new Paragraph({
            spacing: { before: 100, after: 40 },
            tabStops: [{ type: TabStopType.RIGHT, position: TabStopPosition.MAX }],
            children: [
              new TextRun({
                text: roleHeader,
                bold: true,
                font: tmpl.docxFont,
                size: ptToHalfPt(tmpl.bodySizePt + 0.5),
              }),
              ...(dateRange
                ? [
                    new TextRun({
                      text: `\t${dateRange}`,
                      font: tmpl.docxFont,
                      size: ptToHalfPt(tmpl.bodySizePt - 0.5),
                      color: '475569',
                    }),
                  ]
                : []),
            ],
          })
        );
        for (const b of exp.bullets) {
          children.push(
            new Paragraph({
              bullet: { level: 0 },
              spacing: { after: 40 },
              children: [
                new TextRun({
                  text: b.text,
                  font: tmpl.docxFont,
                  size: ptToHalfPt(tmpl.bodySizePt),
                }),
              ],
            })
          );
        }
      }
    }

    if (section === 'projects' && customized.projects.length > 0) {
      addSectionHeading('Projects');
      for (const prj of customized.projects) {
        children.push(
          new Paragraph({
            spacing: { before: 90, after: 40 },
            children: [
              new TextRun({
                text: prj.name,
                bold: true,
                font: tmpl.docxFont,
                size: ptToHalfPt(tmpl.bodySizePt + 0.5),
              }),
              ...(prj.technologies.length > 0
                ? [
                    new TextRun({
                      text: `  (${prj.technologies.join(', ')})`,
                      italics: true,
                      font: tmpl.docxFont,
                      size: ptToHalfPt(tmpl.bodySizePt - 0.5),
                      color: '475569',
                    }),
                  ]
                : []),
            ],
          })
        );
        for (const b of prj.bullets) {
          children.push(
            new Paragraph({
              bullet: { level: 0 },
              spacing: { after: 40 },
              children: [
                new TextRun({
                  text: b.text,
                  font: tmpl.docxFont,
                  size: ptToHalfPt(tmpl.bodySizePt),
                }),
              ],
            })
          );
        }
      }
    }

    if (section === 'education' && customized.education.length > 0) {
      addSectionHeading('Education');
      for (const ed of customized.education) {
        const line = ed.degree && ed.degree !== ed.institution ? `${ed.degree}, ${ed.institution}` : ed.institution;
        children.push(
          new Paragraph({
            spacing: { after: 60 },
            tabStops: [{ type: TabStopType.RIGHT, position: TabStopPosition.MAX }],
            children: [
              new TextRun({
                text: line,
                font: tmpl.docxFont,
                size: ptToHalfPt(tmpl.bodySizePt),
              }),
              ...(ed.end_date_raw && !line.includes(ed.end_date_raw)
                ? [
                    new TextRun({
                      text: `\t${ed.end_date_raw}`,
                      font: tmpl.docxFont,
                      size: ptToHalfPt(tmpl.bodySizePt - 0.5),
                      color: '475569',
                    }),
                  ]
                : []),
            ],
          })
        );
      }
    }

    if (section === 'certifications' && customized.certifications.length > 0) {
      addSectionHeading('Certifications');
      for (const c of customized.certifications) {
        children.push(
          new Paragraph({
            bullet: { level: 0 },
            spacing: { after: 40 },
            children: [
              new TextRun({
                text: [c.name, c.issuer, c.date_raw].filter(Boolean).join(' — '),
                font: tmpl.docxFont,
                size: ptToHalfPt(tmpl.bodySizePt),
              }),
            ],
          })
        );
      }
    }
  }

  const doc = new Document({
    creator: 'Resumly (AutoApply AI)',
    title: `${profile.contact.full_name || 'Resume'}`,
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: ptToTwip(tmpl.marginPt),
              right: ptToTwip(tmpl.marginPt),
              bottom: ptToTwip(tmpl.marginPt),
              left: ptToTwip(tmpl.marginPt),
            },
          },
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  return new Uint8Array(await blob.arrayBuffer());
}
