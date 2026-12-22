export interface RedactionResult {
  redactedText: string;
  tokenMap: Record<string, string>;
  counts: {
    names: number;
    emails: number;
    phones: number;
    urls: number;
  };
}

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const URL_RE = /\b(?:https?:\/\/|www\.)?(?:linkedin\.com|github\.com|gitlab\.com|portfolio\.|behance\.net|dribbble\.com)[^\s,;)|>]+/gi;
// Supports US/EU 3-group (+1 (415) 555-1234, 555-123-4567) and international 2-group (+91 98765 43210)
const PHONE_RE = /(?<!\d)(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?\d{3,4}[\s.-]?\d{3,4}|\d{5}[\s.-]\d{5}|\d{3,4}[\s.-]\d{3}[\s.-]\d{4})(?!\d)/g;

/**
 * Deterministically replaces personal contact identifiers with reversible tokens
 * BEFORE sending resume text to any external model API.
 */
export function redactPii(
  text: string,
  options?: { candidateName?: string | null; extraTerms?: string[] }
): RedactionResult {
  const tokenMap: Record<string, string> = {};
  const reverseMap = new Map<string, string>();
  const counts = { names: 0, emails: 0, phones: 0, urls: 0 };

  const register = (rawValue: string, prefix: string, counterKey: keyof typeof counts): string => {
    const existing = reverseMap.get(rawValue);
    if (existing) return existing;
    counts[counterKey]++;
    const token = `{{${prefix}_${counts[counterKey]}}}`;
    reverseMap.set(rawValue, token);
    tokenMap[token] = rawValue;
    return token;
  };

  let out = text;

  // Mask emails, profile URLs, and phone numbers FIRST so a short name like "Alice"
  // never corrupts "alice@test.org" or "linkedin.com/in/alice".
  out = out.replace(EMAIL_RE, (match) => register(match, 'EMAIL', 'emails'));
  out = out.replace(URL_RE, (match) => register(match, 'PROFILE_URL', 'urls'));
  out = out.replace(PHONE_RE, (match) => {
    const digits = match.replace(/\D/g, '');
    if (digits.length < 9 || digits.length > 15) return match;
    return register(match, 'PHONE', 'phones');
  });

  // Mask candidate name (case-insensitive word-boundary match)
  const name = options?.candidateName?.trim();
  if (name && name.length >= 3) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const nameRe = new RegExp(`\\b${escaped}\\b`, 'gi');
    out = out.replace(nameRe, (match) => register(match, 'CANDIDATE_NAME', 'names'));
  }

  // Mask user-specified extra terms (e.g. street address)
  for (const rawTerm of options?.extraTerms ?? []) {
    const term = rawTerm.trim();
    if (term.length < 3) continue;
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(escaped, 'gi'), (match) =>
      register(match, 'REDACTED', 'names')
    );
  }

  return { redactedText: out, tokenMap, counts };
}

/**
 * Restores original PII tokens locally after receiving API output.
 */
export function restorePii(text: string, tokenMap: Record<string, string>): string {
  let out = text;
  for (const [token, original] of Object.entries(tokenMap)) {
    out = out.split(token).join(original);
  }
  return out;
}

export function restorePiiDeep<T>(value: T, tokenMap: Record<string, string>): T {
  if (typeof value === 'string') return restorePii(value, tokenMap) as T;
  if (Array.isArray(value)) return value.map((item) => restorePiiDeep(item, tokenMap)) as T;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).map(([k, v]) => [
      k,
      restorePiiDeep(v, tokenMap),
    ]);
    return Object.fromEntries(entries) as T;
  }
  return value;
}
