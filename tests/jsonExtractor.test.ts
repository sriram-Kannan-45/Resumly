import { describe, expect, it } from 'vitest';
import { extractAndParseJson, stripThinkingTags } from '../src/core/llm/jsonExtractor';

describe('jsonExtractor', () => {
  it('parses clean JSON directly', () => {
    const res = extractAndParseJson('{"ok":true,"count":3}');
    expect(res.value).toEqual({ ok: true, count: 3 });
    expect(res.hadThinkingTags).toBe(false);
    expect(res.repaired).toBe(false);
  });

  it('strips <think> reasoning tags and markdown fences', () => {
    const raw = `<think>Let me analyze the job description carefully.\n{"fake": 1}</think>\n\`\`\`json\n{"ok": true, "skills": ["Python", "SQL"]}\n\`\`\``;
    const res = extractAndParseJson(raw);
    expect(res.hadThinkingTags).toBe(true);
    expect(res.value).toEqual({ ok: true, skills: ['Python', 'SQL'] });
  });

  it('extracts balanced JSON surrounded by prose and braces inside strings', () => {
    const raw = 'Sure! Here is your result: {"note": "use {braces} safely", "items": [1, 2]} Hope this helps!';
    const res = extractAndParseJson(raw);
    expect(res.value).toEqual({ note: 'use {braces} safely', items: [1, 2] });
    expect(res.repaired).toBe(true);
  });

  it('repairs trailing commas and smart quotes safely', () => {
    const raw = '{“ok”: true, “list”: [“a”, “b”,],}';
    const res = extractAndParseJson(raw);
    expect(res.value).toEqual({ ok: true, list: ['a', 'b'] });
    expect(res.repaired).toBe(true);
  });

  it('handles <|thought|> tags', () => {
    const { cleaned, hadThinkingTags } = stripThinkingTags('<|thought|>hmm<|/thought|>{"a":1}');
    expect(hadThinkingTags).toBe(true);
    expect(cleaned).toBe('{"a":1}');
  });

  it('throws on truncated or missing JSON', () => {
    expect(() => extractAndParseJson('No JSON here at all')).toThrow();
    expect(() => extractAndParseJson('{"truncated": [1, 2')).toThrow();
  });
});
