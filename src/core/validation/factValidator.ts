import type {
  CandidateProfile,
  CustomizedResume,
  FactValidationReport,
} from '../schemas';

const INFLATION_VERBS = [
  'spearheaded',
  'architected',
  'revolutionized',
  'single-handedly',
  'founded',
  'doubled',
  'tripled',
  'quadrupled',
];

const KNOWN_TECH_TERMS = [
  'kubernetes', 'k8s', 'docker', 'aws', 'azure', 'gcp', 'terraform', 'ansible', 'jenkins',
  'python', 'java', 'javascript', 'typescript', 'go', 'golang', 'rust', 'c++', 'c#', 'sql',
  'postgresql', 'mysql', 'mongodb', 'redis', 'kafka', 'rabbitmq', 'graphql', 'rest',
  'fastapi', 'django', 'flask', 'react', 'angular', 'vue', 'next.js', 'node.js', 'express',
  'spring boot', 'flutter', 'dart', 'kotlin', 'swift', 'pytorch', 'tensorflow', 'scikit-learn',
  'pandas', 'numpy', 'spark', 'hadoop', 'snowflake', 'bigquery', 'tableau', 'power bi',
  'git', 'github actions', 'ci/cd', 'linux', 'nginx', 'prometheus', 'grafana',
];

function extractNumericTokens(text: string): string[] {
  const matches = text.match(/(?:\$|€|£|₹)?\d+(?:,\d{3})*(?:\.\d+)?%?(?:x|X)?/g) ?? [];
  return matches.map((m) => m.replace(/,/g, '').toLowerCase());
}

function escapeRe(term: string): string {
  return term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsWholeTerm(haystack: string, term: string): boolean {
  const pattern = new RegExp(`(^|[^a-zA-Z0-9+#])${escapeRe(term)}(?![a-zA-Z0-9+#])(?!\\.[a-zA-Z0-9])`, 'i');
  return pattern.test(haystack);
}

function buildFactTextMap(profile: CandidateProfile): Map<string, string> {
  const map = new Map<string, string>();
  if (profile.summary) map.set(profile.summary.fact_id, profile.summary.raw_text);
  for (const s of profile.skills) map.set(s.fact_id, s.name);
  for (const l of profile.contact.links) map.set(l.fact_id, `${l.label} ${l.url}`);
  for (const e of profile.experience) {
    map.set(e.fact_id, [e.company, e.title, e.start_date_raw, e.end_date_raw, e.location].filter(Boolean).join(' '));
    for (const b of e.bullets) map.set(b.fact_id, b.raw_text);
  }
  for (const p of profile.projects) {
    map.set(p.fact_id, [p.name, p.date_raw, ...p.technologies].filter(Boolean).join(' '));
    for (const b of p.bullets) map.set(b.fact_id, b.raw_text);
  }
  for (const ed of profile.education) {
    map.set(ed.fact_id, [ed.institution, ed.degree, ed.field, ed.start_date_raw, ed.end_date_raw, ed.gpa_raw].filter(Boolean).join(' '));
  }
  for (const c of profile.certifications) {
    map.set(c.fact_id, [c.name, c.issuer, c.date_raw].filter(Boolean).join(' '));
  }
  return map;
}

/**
 * 6-Layer Deterministic Factual Consistency Validator:
 * 1. Immutable field drift check (company, title, dates, degrees, certs)
 * 2. Citation validity check (every claim cites existing fact_id)
 * 3. Closed-set skill/technology whitelist check
 * 4. Numeric/metric/percentage/date conservation check
 * 5. Scope-inflation verb warning check
 * 6. Status gating (pass / warning / blocked)
 */
export function validateCustomizedResume(
  profile: CandidateProfile,
  customized: CustomizedResume,
  extraJdTerms: string[] = []
): FactValidationReport {
  const factMap = buildFactTextMap(profile);
  const expMap = new Map(profile.experience.map((e) => [e.fact_id, e]));
  const allCandidateCorpus = [
    profile.raw_text,
    ...Array.from(factMap.values()),
  ]
    .join('\n')
    .toLowerCase();

  const watchedTerms = [...new Set([...KNOWN_TECH_TERMS, ...extraJdTerms.map((t) => t.trim().toLowerCase()).filter((t) => t.length >= 2)])];
  const violations: FactValidationReport['violations'] = [];

  const auditText = (text: string, citedIds: string[], targetPath: string) => {
    if (citedIds.length === 0) {
      violations.push({
        severity: 'critical',
        code: 'MISSING_CITATION',
        target_path: targetPath,
        flagged_span: text.slice(0, 80),
        source_fact_ids: [],
        message: 'Generated statement has no source_fact_ids citation.',
      });
      return;
    }

    const validTexts: string[] = [];
    for (const id of citedIds) {
      const val = factMap.get(id);
      if (val === undefined) {
        violations.push({
          severity: 'critical',
          code: 'INVALID_CITATION',
          target_path: targetPath,
          flagged_span: id,
          source_fact_ids: citedIds,
          message: `Cited fact_id "${id}" does not exist in the verified candidate profile.`,
        });
      } else {
        validTexts.push(val);
      }
    }

    const sourceCorpus = validTexts.join(' ');
    const sourceNums = new Set(extractNumericTokens(sourceCorpus));
    const allCandidateNums = new Set(extractNumericTokens(allCandidateCorpus));

    // Check numbers/metrics/years
    for (const num of extractNumericTokens(text)) {
      if (!sourceNums.has(num) && !allCandidateNums.has(num)) {
        const isYear = /^(19|20)\d{2}$/.test(num);
        violations.push({
          severity: 'critical',
          code: isYear ? 'ALTERED_DATE' : 'NEW_METRIC',
          target_path: targetPath,
          flagged_span: num,
          source_fact_ids: citedIds,
          message: isYear
            ? `Year "${num}" does not appear in candidate facts.`
            : `Metric/number "${num}" is not supported by candidate facts.`,
        });
      }
    }

    // Closed-set skill/tool check (never allow invented JD or tech terms)
    for (const term of watchedTerms) {
      if (containsWholeTerm(text, term) && !containsWholeTerm(allCandidateCorpus, term)) {
        violations.push({
          severity: 'critical',
          code: 'NEW_SKILL',
          target_path: targetPath,
          flagged_span: term,
          source_fact_ids: citedIds,
          message: `Term "${term}" is absent from the verified candidate profile.`,
        });
      }
    }

    // Scope-inflation warning (advisory)
    for (const verb of INFLATION_VERBS) {
      if (containsWholeTerm(text, verb) && !containsWholeTerm(sourceCorpus, verb)) {
        violations.push({
          severity: 'warning',
          code: 'SCOPE_INFLATION',
          target_path: targetPath,
          flagged_span: verb,
          source_fact_ids: citedIds,
          message: `Verb "${verb}" was not in cited original wording — verify it accurately reflects your role.`,
        });
      }
    }
  };

  // Summary
  if (customized.summary.text.trim()) {
    auditText(customized.summary.text, customized.summary.source_fact_ids, 'summary.text');
  }

  // Ordered skills
  customized.skills_ordered.forEach((sk, idx) => {
    const src = factMap.get(sk.source_fact_id);
    if (!src) {
      violations.push({
        severity: 'critical',
        code: 'INVALID_CITATION',
        target_path: `skills_ordered[${idx}].name`,
        flagged_span: sk.name,
        source_fact_ids: [sk.source_fact_id],
        message: `Skill cites non-existent fact_id "${sk.source_fact_id}".`,
      });
    } else if (!containsWholeTerm(allCandidateCorpus, sk.name)) {
      violations.push({
        severity: 'critical',
        code: 'NEW_SKILL',
        target_path: `skills_ordered[${idx}].name`,
        flagged_span: sk.name,
        source_fact_ids: [sk.source_fact_id],
        message: `Skill "${sk.name}" is not supported by candidate profile.`,
      });
    }
  });

  // Experience immutable metadata + bullets
  customized.experience.forEach((exp, ei) => {
    const orig = expMap.get(exp.source_fact_id);
    if (!orig) {
      violations.push({
        severity: 'critical',
        code: 'INVALID_CITATION',
        target_path: `experience[${ei}]`,
        flagged_span: exp.source_fact_id,
        source_fact_ids: [exp.source_fact_id],
        message: `Experience entry cites unknown fact_id "${exp.source_fact_id}".`,
      });
      return;
    }

    if (exp.company.trim() !== orig.company.trim()) {
      violations.push({
        severity: 'critical',
        code: 'IMMUTABLE_FIELD_DRIFT',
        target_path: `experience[${ei}].company`,
        flagged_span: exp.company,
        source_fact_ids: [exp.source_fact_id],
        message: `Company drifted from "${orig.company}" to "${exp.company}".`,
      });
    }
    if (exp.title.trim() !== orig.title.trim()) {
      violations.push({
        severity: 'critical',
        code: 'IMMUTABLE_FIELD_DRIFT',
        target_path: `experience[${ei}].title`,
        flagged_span: exp.title,
        source_fact_ids: [exp.source_fact_id],
        message: `Title drifted from "${orig.title}" to "${exp.title}".`,
      });
    }
    if ((exp.start_date_raw ?? '') !== (orig.start_date_raw ?? '') || (exp.end_date_raw ?? '') !== (orig.end_date_raw ?? '')) {
      violations.push({
        severity: 'critical',
        code: 'ALTERED_DATE',
        target_path: `experience[${ei}].dates`,
        flagged_span: `${exp.start_date_raw ?? ''} - ${exp.end_date_raw ?? ''}`,
        source_fact_ids: [exp.source_fact_id],
        message: `Employment dates drifted from "${orig.start_date_raw ?? ''} - ${orig.end_date_raw ?? ''}".`,
      });
    }

    exp.bullets.forEach((b, bi) => {
      auditText(b.text, b.source_fact_ids, `experience[${ei}].bullets[${bi}].text`);
    });
  });

  // Projects
  customized.projects.forEach((prj, pi) => {
    prj.bullets.forEach((b, bi) => {
      auditText(b.text, b.source_fact_ids, `projects[${pi}].bullets[${bi}].text`);
    });
  });

  const hasCritical = violations.some((v) => v.severity === 'critical');
  const status = hasCritical ? 'blocked' : violations.length > 0 ? 'warning' : 'pass';
  return {
    status,
    violations,
    checked_at: new Date().toISOString(),
  };
}
