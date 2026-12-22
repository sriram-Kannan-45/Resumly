import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { generateStructured, probeCapabilities } from '../src/core/llm/adapter';
import type { ApiProfile } from '../src/core/llm/types';

function makeProfile(overrides: Partial<ApiProfile> = {}): ApiProfile {
  return {
    id: 'p1',
    label: 'Test',
    presetId: 'openai',
    kind: 'openai-compatible',
    baseUrl: 'https://api.example.com/v1',
    modelId: 'test-model',
    authHeader: 'Authorization',
    authPrefix: 'Bearer ',
    routingMode: 'direct',
    relayUrl: '/v1/relay/chat',
    timeoutMs: 5000,
    maxRetries: 2,
    isDefault: true,
    createdAt: '',
    updatedAt: '',
    ...overrides,
  };
}

const DemoSchema = z.object({
  ok: z.boolean(),
  skills: z.array(z.string()),
});
const DEMO_JSON_SCHEMA = {
  type: 'object',
  properties: { ok: { type: 'boolean' }, skills: { type: 'array', items: { type: 'string' } } },
  required: ['ok', 'skills'],
  additionalProperties: false,
};

describe('universal LLM adapter', () => {
  it('handles OpenAI Tier 1 strict json_schema cleanly', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"ok":true,"skills":["Python"]}' } }],
          usage: { prompt_tokens: 40, completion_tokens: 12 },
        }),
        { status: 200 }
      )
    );
    const res = await generateStructured({
      profile: makeProfile(),
      apiKey: 'sk-test',
      messages: [{ role: 'user', content: 'extract' }],
      schema: DemoSchema,
      jsonSchema: DEMO_JSON_SCHEMA,
      schemaName: 'demo',
      options: { fetchImpl: fetchMock, sleepImpl: async () => {} },
    });
    expect(res.data).toEqual({ ok: true, skills: ['Python'] });
    expect(res.usedTier).toBe(1);
    expect(res.repairAttempts).toBe(0);
  });

  it('auto-downgrades Tier 1 -> Tier 2 -> Tier 3 and drops temperature/system if rejected', async () => {
    let callNum = 0;
    const fetchMock = vi.fn().mockImplementation(async (_url, init) => {
      callNum++;
      const body = JSON.parse(String(init?.body));
      if (callNum === 1) {
        return new Response('temperature not supported for reasoning model', { status: 400 });
      }
      if (callNum === 2) {
        expect(body.temperature).toBeUndefined();
        return new Response('system role not supported', { status: 400 });
      }
      if (callNum === 3) {
        expect(body.messages.every((m: { role: string }) => m.role !== 'system')).toBe(true);
        return new Response('json_schema not supported', { status: 400 });
      }
      if (callNum === 4) {
        return new Response('response_format json_object unsupported', { status: 400 });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '<think>reasoning</think>```json\n{"ok":true,"skills":["SQL"]}\n```' } }],
        }),
        { status: 200 }
      );
    });

    const res = await generateStructured({
      profile: makeProfile(),
      apiKey: 'sk-test',
      messages: [
        { role: 'system', content: 'Be accurate.' },
        { role: 'user', content: 'go' },
      ],
      schema: DemoSchema,
      jsonSchema: DEMO_JSON_SCHEMA,
      schemaName: 'demo',
      options: { fetchImpl: fetchMock, sleepImpl: async () => {}, temperature: 0.2 },
    });
    expect(res.usedTier).toBe(3);
    expect(res.hadThinkingTags).toBe(true);
    expect(res.data).toEqual({ ok: true, skills: ['SQL'] });
  });

  it('repairs schema mismatch via targeted retry call', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":"yes","skills":[]}' } }] }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true,"skills":["FastAPI"]}' } }] }), { status: 200 })
      );

    const res = await generateStructured({
      profile: makeProfile(),
      apiKey: 'sk-test',
      messages: [{ role: 'user', content: 'go' }],
      schema: DemoSchema,
      jsonSchema: DEMO_JSON_SCHEMA,
      schemaName: 'demo',
      options: { fetchImpl: fetchMock, sleepImpl: async () => {} },
    });
    expect(res.repairAttempts).toBe(1);
    expect(res.data.ok).toBe(true);
  });

  it('handles Anthropic native tool_use schema response', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url, init) => {
      expect(String(url)).toBe('https://api.anthropic.com/v1/messages');
      const headers = init?.headers as Record<string, string>;
      expect(headers['x-api-key']).toBe('sk-ant');
      expect(headers['anthropic-version']).toBe('2023-06-01');
      return new Response(
        JSON.stringify({
          content: [{ type: 'tool_use', name: 'demo', input: { ok: true, skills: ['TypeScript'] } }],
          usage: { input_tokens: 55, output_tokens: 18 },
        }),
        { status: 200 }
      );
    });

    const res = await generateStructured({
      profile: makeProfile({
        kind: 'anthropic',
        baseUrl: 'https://api.anthropic.com/v1',
        authHeader: 'x-api-key',
        authPrefix: '',
      }),
      apiKey: 'sk-ant',
      messages: [{ role: 'system', content: 'sys' }, { role: 'user', content: 'go' }],
      schema: DemoSchema,
      jsonSchema: DEMO_JSON_SCHEMA,
      schemaName: 'demo',
      options: { fetchImpl: fetchMock, sleepImpl: async () => {} },
    });
    expect(res.data).toEqual({ ok: true, skills: ['TypeScript'] });
  });

  it('handles Gemini native responseSchema format', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url) => {
      expect(String(url)).toContain(':generateContent');
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: '{"ok":true,"skills":["Go"]}' }] } }],
        }),
        { status: 200 }
      );
    });

    const res = await generateStructured({
      profile: makeProfile({
        kind: 'gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        modelId: 'gemini-2.0-flash',
        authHeader: 'x-goog-api-key',
        authPrefix: '',
      }),
      apiKey: 'gm-key',
      messages: [{ role: 'user', content: 'go' }],
      schema: DemoSchema,
      jsonSchema: DEMO_JSON_SCHEMA,
      schemaName: 'demo',
      options: { fetchImpl: fetchMock, sleepImpl: async () => {} },
    });
    expect(res.data).toEqual({ ok: true, skills: ['Go'] });
  });

  it('retries 429 rate limits and auto-falls back to relay on CORS error in auto mode', async () => {
    const sleepMock = vi.fn(async () => {});
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch (CORS)'))
      .mockResolvedValueOnce(new Response('Too many requests', { status: 429, headers: { 'Retry-After': '1' } }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true,"echo":"ready"}' } }] }), { status: 200 })
      );

    const caps = await probeCapabilities(
      makeProfile({ routingMode: 'auto' }),
      'sk-test',
      { fetchImpl: fetchMock, sleepImpl: sleepMock }
    );
    expect(caps.reachable).toBe(true);
    expect(sleepMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[1][0])).toBe('/v1/relay/chat');
  });
});
