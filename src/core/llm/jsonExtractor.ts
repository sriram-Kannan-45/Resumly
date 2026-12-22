export interface ExtractedJsonResult {
  value: unknown;
  hadThinkingTags: boolean;
  repaired: boolean;
  rawJson: string;
}

/**
 * Strips reasoning/thought channels emitted by reasoning models (e.g. <think>...</think>,
 * <|thought|>...</|thought|>, <reasoning>...</reasoning>).
 */
export function stripThinkingTags(text: string): { cleaned: string; hadThinkingTags: boolean } {
  const patterns = [
    /<think\b[^>]*>[\s\S]*?<\/think>/gi,
    /<reasoning\b[^>]*>[\s\S]*?<\/reasoning>/gi,
    /<\|thought\|>[\s\S]*?<\|\/thought\|>/gi,
  ];
  let cleaned = text;
  let hadThinkingTags = false;
  for (const re of patterns) {
    if (re.test(cleaned)) {
      hadThinkingTags = true;
      cleaned = cleaned.replace(re, '');
    }
  }
  // Handle unclosed <think> if model hit token limit after emitting JSON? Leave untouched only if no closing tag exists.
  return { cleaned: cleaned.trim(), hadThinkingTags };
}

/**
 * Extracts content inside markdown fenced blocks if present (prefers ```json).
 */
function unwrapCodeFence(text: string): string {
  const jsonFence = text.match(/```(?:json|JSON)\s*([\s\S]*?)```/);
  if (jsonFence) return jsonFence[1].trim();
  const anyFence = text.match(/```\s*([\s\S]*?)```/);
  if (anyFence && (anyFence[1].trim().startsWith('{') || anyFence[1].trim().startsWith('['))) {
    return anyFence[1].trim();
  }
  return text;
}

/**
 * Scans string for the first balanced JSON object `{...}` or array `[...]`,
 * properly ignoring braces/brackets inside quoted strings and escaped characters.
 */
function extractBalancedJson(text: string): string | null {
  const firstObj = text.indexOf('{');
  const firstArr = text.indexOf('[');
  let start = -1;
  let openChar = '{';
  let closeChar = '}';

  if (firstObj !== -1 && (firstArr === -1 || firstObj < firstArr)) {
    start = firstObj;
    openChar = '{';
    closeChar = '}';
  } else if (firstArr !== -1) {
    start = firstArr;
    openChar = '[';
    closeChar = ']';
  } else {
    return null;
  }

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === openChar) {
      depth++;
    } else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
  }
  return null;
}

/**
 * Applies minimal, non-destructive syntax cleanups (smart quotes, trailing commas, BOM).
 * Never invents missing content or keys.
 */
function safeSyntaxRepair(jsonStr: string): string {
  return jsonStr
    .replace(/^\uFEFF/, '')
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/,\s*([}\]])/g, '$1');
}

export function extractAndParseJson(rawText: string): ExtractedJsonResult {
  const { cleaned, hadThinkingTags } = stripThinkingTags(rawText);
  const unwrapped = unwrapCodeFence(cleaned);

  // Fast path: already valid JSON
  try {
    return {
      value: JSON.parse(unwrapped),
      hadThinkingTags,
      repaired: false,
      rawJson: unwrapped,
    };
  } catch {
    // Fall through to balanced extraction & safe syntax cleanup
  }

  const balanced = extractBalancedJson(unwrapped) ?? extractBalancedJson(cleaned);
  if (!balanced) {
    throw new SyntaxError('No complete JSON object or array found in model response.');
  }

  try {
    return {
      value: JSON.parse(balanced),
      hadThinkingTags,
      repaired: balanced !== unwrapped,
      rawJson: balanced,
    };
  } catch {
    const fixed = safeSyntaxRepair(balanced);
    return {
      value: JSON.parse(fixed),
      hadThinkingTags,
      repaired: true,
      rawJson: fixed,
    };
  }
}
