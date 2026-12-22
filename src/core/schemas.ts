import { z } from 'zod';

export const ProvenanceSchema = z.enum(['original_resume', 'user_verified']);

export const LinkFactSchema = z.object({
  fact_id: z.string().min(1),
  label: z.string(),
  url: z.string(),
  provenance: ProvenanceSchema.default('original_resume'),
});

export const SkillFactSchema = z.object({
  fact_id: z.string().min(1),
  name: z.string().min(1),
  category: z.string().nullable().default(null),
  provenance: ProvenanceSchema.default('original_resume'),
  source_span: z.string().default(''),
});

export const BulletFactSchema = z.object({
  fact_id: z.string().min(1),
  raw_text: z.string().min(1),
  extracted_metrics: z.array(z.string()).default([]),
  provenance: ProvenanceSchema.default('original_resume'),
  source_span: z.string().default(''),
});

export const ExperienceFactSchema = z.object({
  fact_id: z.string().min(1),
  company: z.string(),
  title: z.string(),
  location: z.string().nullable().default(null),
  start_date_raw: z.string().nullable().default(null),
  end_date_raw: z.string().nullable().default(null),
  is_current: z.boolean().default(false),
  provenance: ProvenanceSchema.default('original_resume'),
  bullets: z.array(BulletFactSchema).default([]),
});

export const ProjectFactSchema = z.object({
  fact_id: z.string().min(1),
  name: z.string(),
  date_raw: z.string().nullable().default(null),
  url: z.string().nullable().default(null),
  technologies: z.array(z.string()).default([]),
  provenance: ProvenanceSchema.default('original_resume'),
  bullets: z.array(BulletFactSchema).default([]),
});

export const EducationFactSchema = z.object({
  fact_id: z.string().min(1),
  institution: z.string(),
  degree: z.string(),
  field: z.string().nullable().default(null),
  start_date_raw: z.string().nullable().default(null),
  end_date_raw: z.string().nullable().default(null),
  gpa_raw: z.string().nullable().default(null),
  provenance: ProvenanceSchema.default('original_resume'),
});

export const CertificationFactSchema = z.object({
  fact_id: z.string().min(1),
  name: z.string(),
  issuer: z.string().nullable().default(null),
  date_raw: z.string().nullable().default(null),
  provenance: ProvenanceSchema.default('original_resume'),
});

export const CandidateProfileSchema = z.object({
  schema_version: z.literal('1.0').default('1.0'),
  profile_id: z.string().min(1),
  label: z.string().default('Master Resume'),
  source_file_name: z.string().default(''),
  source_file_type: z.enum(['pdf', 'docx', 'txt', 'manual']).default('manual'),
  source_sha256: z.string().default(''),
  raw_text: z.string().default(''),
  extraction_confidence: z.number().min(0).max(1).default(1),
  extraction_warnings: z.array(z.string()).default([]),
  contact: z.object({
    full_name: z.string().default(''),
    email: z.string().nullable().default(null),
    phone: z.string().nullable().default(null),
    location: z.string().nullable().default(null),
    links: z.array(LinkFactSchema).default([]),
  }),
  summary: z
    .object({
      fact_id: z.string(),
      raw_text: z.string(),
      provenance: ProvenanceSchema.default('original_resume'),
    })
    .nullable()
    .default(null),
  skills: z.array(SkillFactSchema).default([]),
  experience: z.array(ExperienceFactSchema).default([]),
  projects: z.array(ProjectFactSchema).default([]),
  education: z.array(EducationFactSchema).default([]),
  certifications: z.array(CertificationFactSchema).default([]),
  updated_at: z.string().default(() => new Date().toISOString()),
});

export type CandidateProfile = z.infer<typeof CandidateProfileSchema>;

export const JdSkillSchema = z.object({
  term: z.string().min(1),
  jd_quote: z.string().default(''),
});

export const JdKeywordSchema = z.object({
  term: z.string().min(1),
  category: z.enum(['technical', 'domain', 'soft', 'certification', 'tool']).default('technical'),
  priority: z.enum(['high', 'medium', 'low']).default('medium'),
});

export const JobDescriptionProfileSchema = z.object({
  schema_version: z.literal('1.0').default('1.0'),
  jd_id: z.string().min(1),
  job_title: z.string().default('Unspecified Role'),
  company: z.string().nullable().default(null),
  seniority: z
    .enum(['intern', 'junior', 'mid', 'senior', 'lead', 'manager', 'unspecified'])
    .default('unspecified'),
  min_years_experience: z.number().nullable().default(null),
  education_requirements: z.array(z.string()).default([]),
  required_skills: z.array(JdSkillSchema).default([]),
  preferred_skills: z.array(JdSkillSchema).default([]),
  responsibilities: z.array(z.string()).default([]),
  ats_keywords: z.array(JdKeywordSchema).default([]),
});

export type JobDescriptionProfile = z.infer<typeof JobDescriptionProfileSchema>;

export const SkillMatchMatrixSchema = z.object({
  matched_skills: z.array(
    z.object({
      jd_term: z.string(),
      source_fact_ids: z.array(z.string()).min(1),
    })
  ),
  missing_skills: z.array(
    z.object({
      term: z.string(),
      requirement_level: z.enum(['required', 'preferred']),
      reason: z.string().default('Not found in candidate profile'),
    })
  ),
  prioritized_project_ids: z.array(z.string()).default([]),
});

export type SkillMatchMatrix = z.infer<typeof SkillMatchMatrixSchema>;

export const CustomizedBulletSchema = z.object({
  text: z.string().min(1),
  source_fact_ids: z.array(z.string()).min(1),
  matched_jd_terms: z.array(z.string()).default([]),
  change_type: z.enum(['unchanged', 'rephrased', 'reordered']).default('rephrased'),
});

export const CustomizedResumeSchema = z.object({
  schema_version: z.literal('1.0').default('1.0'),
  generation_id: z.string().min(1),
  profile_id: z.string().min(1),
  jd_id: z.string().min(1),
  model_id: z.string().default(''),
  section_order: z.array(z.string()).default(['summary', 'skills', 'experience', 'projects', 'education', 'certifications']),
  summary: z.object({
    text: z.string(),
    source_fact_ids: z.array(z.string()).default([]),
  }),
  skills_ordered: z.array(
    z.object({
      name: z.string(),
      source_fact_id: z.string().min(1),
      matched_jd_terms: z.array(z.string()).default([]),
    })
  ),
  experience: z.array(
    z.object({
      source_fact_id: z.string().min(1),
      company: z.string(),
      title: z.string(),
      location: z.string().nullable().default(null),
      start_date_raw: z.string().nullable().default(null),
      end_date_raw: z.string().nullable().default(null),
      bullets: z.array(CustomizedBulletSchema),
    })
  ),
  projects: z.array(
    z.object({
      source_fact_id: z.string().min(1),
      name: z.string(),
      date_raw: z.string().nullable().default(null),
      technologies: z.array(z.string()).default([]),
      bullets: z.array(CustomizedBulletSchema),
    })
  ),
  education: z.array(EducationFactSchema).default([]),
  certifications: z.array(CertificationFactSchema).default([]),
  missing_skills: z
    .array(
      z.object({
        term: z.string(),
        requirement_level: z.enum(['required', 'preferred']),
        reason: z.string().default('Not found in candidate profile'),
      })
    )
    .default([]),
});

export type CustomizedResume = z.infer<typeof CustomizedResumeSchema>;

export const FactViolationSchema = z.object({
  severity: z.enum(['critical', 'warning']),
  code: z.enum([
    'NEW_SKILL',
    'NEW_METRIC',
    'ALTERED_NUMBER',
    'ALTERED_DATE',
    'MISSING_CITATION',
    'INVALID_CITATION',
    'IMMUTABLE_FIELD_DRIFT',
    'SCOPE_INFLATION',
  ]),
  target_path: z.string(),
  flagged_span: z.string(),
  source_fact_ids: z.array(z.string()).default([]),
  message: z.string(),
});

export const FactValidationReportSchema = z.object({
  status: z.enum(['pass', 'warning', 'blocked']),
  violations: z.array(FactViolationSchema),
  checked_at: z.string().default(() => new Date().toISOString()),
});

export type FactValidationReport = z.infer<typeof FactValidationReportSchema>;

export const AtsCategoryScoreSchema = z.object({
  score: z.number().min(0).max(100),
  weight: z.number().min(0).max(1),
  weighted_points: z.number().min(0).max(100),
  findings: z.array(z.string()),
});

export const ATSCompatibilityReportSchema = z.object({
  disclaimer: z.string(),
  overall_score: z.number().min(0).max(100),
  band: z.enum(['strong', 'good', 'needs_attention', 'poor']),
  categories: z.object({
    keyword_relevance: AtsCategoryScoreSchema,
    section_structure: AtsCategoryScoreSchema,
    skill_coverage: AtsCategoryScoreSchema,
    document_readability: AtsCategoryScoreSchema,
    content_completeness: AtsCategoryScoreSchema,
  }),
  matched_keywords: z.array(z.string()),
  missing_keywords: z.array(z.string()),
  recommendations: z.array(z.string()),
});

export type ATSCompatibilityReport = z.infer<typeof ATSCompatibilityReportSchema>;
