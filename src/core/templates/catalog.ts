export interface ResumeTemplateSpec {
  id: 'classic-serif' | 'modern-sans' | 'technical-compact' | 'academic-entry';
  name: string;
  description: string;
  docxFont: string;
  pdfFontFamily: 'serif' | 'sans';
  accentHex: string; // Hex without '#'
  bodySizePt: number;
  headingSizePt: number;
  nameSizePt: number;
  marginPt: number;
  sectionOrder: ('summary' | 'skills' | 'experience' | 'projects' | 'education' | 'certifications')[];
  isAtsSafe: true;
}

export const RESUME_TEMPLATES: ResumeTemplateSpec[] = [
  {
    id: 'modern-sans',
    name: 'Modern Clean Sans',
    description: 'Clean single-column sans-serif with subtle indigo heading rule. Great all-around default.',
    docxFont: 'Calibri',
    pdfFontFamily: 'sans',
    accentHex: '3730A3',
    bodySizePt: 10,
    headingSizePt: 11.5,
    nameSizePt: 20,
    marginPt: 46,
    sectionOrder: ['summary', 'skills', 'experience', 'projects', 'education', 'certifications'],
    isAtsSafe: true,
  },
  {
    id: 'classic-serif',
    name: 'Classic Executive',
    description: 'Traditional serif typography with clean charcoal rules for corporate and leadership roles.',
    docxFont: 'Georgia',
    pdfFontFamily: 'serif',
    accentHex: '1E293B',
    bodySizePt: 10.5,
    headingSizePt: 12,
    nameSizePt: 21,
    marginPt: 50,
    sectionOrder: ['summary', 'experience', 'education', 'skills', 'projects', 'certifications'],
    isAtsSafe: true,
  },
  {
    id: 'technical-compact',
    name: 'Technical Compact',
    description: 'Skills-forward tight spacing built to keep engineering resumes crisp and 1-page friendly.',
    docxFont: 'Arial',
    pdfFontFamily: 'sans',
    accentHex: '0F766E',
    bodySizePt: 9.5,
    headingSizePt: 11,
    nameSizePt: 18,
    marginPt: 38,
    sectionOrder: ['summary', 'skills', 'experience', 'projects', 'certifications', 'education'],
    isAtsSafe: true,
  },
  {
    id: 'academic-entry',
    name: 'Academic & Entry',
    description: 'Education and projects prioritized for graduates, interns, and research applicants.',
    docxFont: 'Times New Roman',
    pdfFontFamily: 'serif',
    accentHex: '334155',
    bodySizePt: 10,
    headingSizePt: 11.5,
    nameSizePt: 19,
    marginPt: 46,
    sectionOrder: ['summary', 'education', 'projects', 'skills', 'experience', 'certifications'],
    isAtsSafe: true,
  },
];

export function getTemplateById(id: string): ResumeTemplateSpec {
  return RESUME_TEMPLATES.find((t) => t.id === id) ?? RESUME_TEMPLATES[0];
}
