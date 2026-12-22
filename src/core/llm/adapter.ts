import type { ZodType, ZodTypeDef } from 'zod';
import { extractAndParseJson, stripThinkingTags } from './jsonExtractor';
import { estimateMessagesTokens, estimateTokens } from './tokenEstimator';
import {
  LlmAdapterError,
  type ApiProfile,
  type ChatMessage,
  type JsonTier,
  type LlmCallOptions,
  type LlmRawResult,
  type ModelCapabilities,
} from './types';

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function buildAuthHeader(profile: ApiProfile, apiKey: string): Record<string, string> {
  if (!apiKey.trim()) return {};
  return { [profile.authHeader]: `${profile.authPrefix}${apiKey.trim()}` };
}

function mergeSystemIntoUser(messages: ChatMessage[]): ChatMessage[] {
  const sysParts = messages.filter((m) => m.role === 'system').map((m) => m.content.trim());
  const nonSys = messages.filter((m) => m.role !== 'system');
  if (sysParts.length === 0) return nonSys;
  const sysBlock = `SYSTEM INSTRUCTIONS:\n${sysParts.join('\n\n')}\n\n---\n`;
  if (nonSys.length === 0) return [{ role: 'user', content: sysBlock }];
  if (nonSys[0].role === 'user') {
    return [{ role: 'user', content: `${sysBlock}${nonSys[0].content}` }, ...nonSys.slice(1)];
  }
  return [{ role: 'user', content: sysBlock }, ...nonSys];
}

function parseRetryAfterMs(headerVal: string | null): number | null {
  if (!headerVal) return null;
  const seconds = Number(headerVal);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 30_000);
  const dateMs = Date.parse(headerVal);
  if (Number.isFinite(dateMs)) return Math.min(Math.max(0, dateMs - Date.now()), 30_000);
  return null;
}

function buildTargetAndBody(params: {
  profile: ApiProfile;
  apiKey: string;
  messages: ChatMessage[];
  tier: JsonTier;
  jsonSchema?: Record<string, unknown>;
  schemaName?: string;
  temperature?: number;
  maxOutputTokens?: number;
  includeSystemRole: boolean;
  includeTemperature: boolean;
  useMaxCompletionTokens: boolean;
}): { targetUrl: string; headers: Record<string, string>; payload: Record<string, unknown> } {
  const {
    profile,
    apiKey,
    tier,
    jsonSchema,
    schemaName = 'structured_output',
    temperature,
    maxOutputTokens = 1500,
    includeSystemRole,
    includeTemperature,
    useMaxCompletionTokens,
  } = params;

  const messages = includeSystemRole ? params.messages : mergeSystemIntoUser(params.messages);
  const base = normalizeBaseUrl(profile.baseUrl);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...buildAuthHeader(profile, apiKey),
    ...(profile.extraHeaders ?? {}),
  };

  if (profile.kind === 'anthropic') {
    const sys = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const convo = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role, content: m.content }));
    headers['anthropic-version'] = headers['anthropic-version'] ?? '2023-06-01';
    const payload: Record<string, unknown> = {
      model: profile.modelId,
      max_tokens: maxOutputTokens,
      messages: convo,
    };
    if (sys) payload.system = sys;
    if (includeTemperature && temperature !== undefined) payload.temperature = temperature;
    if (tier === 1 && jsonSchema) {
      payload.tools = [
        {
          name: schemaName,
          description: 'Emit the structured JSON result strictly matching the schema.',
          input_schema: jsonSchema,
        },
      ];
      payload.tool_choice = { type: 'tool', name: schemaName };
    }
    return { targetUrl: `${base}/messages`, headers, payload };
  }

  if (profile.kind === 'gemini') {
    const sys = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
    const contents = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));
    const generationConfig: Record<string, unknown> = {
      maxOutputTokens,
    };
    if (includeTemperature && temperature !== undefined) generationConfig.temperature = temperature;
    if (tier === 1 && jsonSchema) {
      generationConfig.responseMimeType = 'application/json';
      generationConfig.responseSchema = jsonSchema;
    } else if (tier === 2) {
      generationConfig.responseMimeType = 'application/json';
    }
    const payload: Record<string, unknown> = { contents, generationConfig };
    if (sys) payload.systemInstruction = { parts: [{ text: sys }] };
    const encodedModel = encodeURIComponent(profile.modelId);
    return {
      targetUrl: `${base}/models/${encodedModel}:generateContent`,
      headers,
      payload,
    };
  }

  // OpenAI-compatible default (covers OpenAI, OpenRouter, Groq, DeepSeek, Mistral, Together, xAI, Azure, custom)
  const payload: Record<string, unknown> = {
    model: profile.modelId,
    messages,
  };
  if (useMaxCompletionTokens) {
    payload.max_completion_tokens = maxOutputTokens;
  } else {
    payload.max_tokens = maxOutputTokens;
  }
  if (includeTemperature && temperature !== undefined) payload.temperature = temperature;

  if (tier === 1 && jsonSchema) {
    payload.response_format = {
      type: 'json_schema',
      json_schema: {
        name: schemaName,
        strict: true,
        schema: jsonSchema,
      },
    };
  } else if (tier === 2) {
    payload.response_format = { type: 'json_object' };
  }

  const endpoint = base.includes('/chat/completions')
    ? base
    : base.includes('?')
      ? base.replace('?', '/chat/completions?')
      : `${base}/chat/completions`;
  return { targetUrl: endpoint, headers, payload };
}

function parseProviderResponse(
  kind: ApiProfile['kind'],
  json: Record<string, unknown>
): { text: string; usage?: { promptTokens?: number; completionTokens?: number } } {
  if (kind === 'anthropic') {
    const content = Array.isArray(json.content) ? json.content : [];
    const toolBlock = content.find(
      (b): b is Record<string, unknown> =>
        typeof b === 'object' && b !== null && (b as Record<string, unknown>).type === 'tool_use'
    );
    const usageRaw = json.usage as Record<string, unknown> | undefined;
    const usage = usageRaw
      ? {
          promptTokens: typeof usageRaw.input_tokens === 'number' ? usageRaw.input_tokens : undefined,
          completionTokens:
            typeof usageRaw.output_tokens === 'number' ? usageRaw.output_tokens : undefined,
        }
      : undefined;
    if (toolBlock && toolBlock.input !== undefined) {
      return { text: JSON.stringify(toolBlock.input), usage };
    }
    const textBlock = content.find(
      (b): b is Record<string, unknown> =>
        typeof b === 'object' && b !== null && (b as Record<string, unknown>).type === 'text'
    );
    return { text: typeof textBlock?.text === 'string' ? textBlock.text : '', usage };
  }

  if (kind === 'gemini') {
    const candidates = Array.isArray(json.candidates) ? json.candidates : [];
    const first = candidates[0] as Record<string, unknown> | undefined;
    const contentObj = first?.content as Record<string, unknown> | undefined;
    const parts = Array.isArray(contentObj?.parts) ? contentObj.parts : [];
    const text = parts
      .map((p) => (typeof p === 'object' && p !== null && 'text' in p ? String((p as { text: unknown }).text) : ''))
      .join('');
    const meta = json.usageMetadata as Record<string, unknown> | undefined;
    const usage = meta
      ? {
          promptTokens:
            typeof meta.promptTokenCount === 'number' ? meta.promptTokenCount : undefined,
          completionTokens:
            typeof meta.candidatesTokenCount === 'number' ? meta.candidatesTokenCount : undefined,
        }
      : undefined;
    return { text, usage };
  }

  // OpenAI-compatible
  const choices = Array.isArray(json.choices) ? json.choices : [];
  const first = choices[0] as Record<string, unknown> | undefined;
  const message = first?.message as Record<string, unknown> | undefined;
  let text = '';
  if (typeof message?.content === 'string') {
    text = message.content;
  } else if (Array.isArray(message?.content)) {
    text = message.content
      .map((part) =>
        typeof part === 'object' && part !== null && 'text' in part
          ? String((part as { text: unknown }).text)
          : ''
      )
      .join('');
  }
  const usageRaw = json.usage as Record<string, unknown> | undefined;
  const usage = usageRaw
    ? {
        promptTokens: typeof usageRaw.prompt_tokens === 'number' ? usageRaw.prompt_tokens : undefined,
        completionTokens:
          typeof usageRaw.completion_tokens === 'number' ? usageRaw.completion_tokens : undefined,
      }
    : undefined;
  return { text, usage };
}

async function executeHttpOnce(params: {
  profile: ApiProfile;
  targetUrl: string;
  headers: Record<string, string>;
  payload: Record<string, unknown>;
  useRelay: boolean;
  fetchImpl: typeof fetch;
  timeoutMs: number;
  externalSignal?: AbortSignal;
}): Promise<Response> {
  const { profile, targetUrl, headers, payload, useRelay, fetchImpl, timeoutMs, externalSignal } =
    params;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Request timed out')), timeoutMs);
  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    if (useRelay) {
      const relayBase = normalizeBaseUrl(profile.relayUrl || '/v1/relay/chat');
      const relayEndpoint = relayBase.endsWith('/v1/relay/chat')
        ? relayBase
        : `${relayBase}/v1/relay/chat`;
      return await fetchImpl(relayEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetUrl,
          method: 'POST',
          headers,
          payload,
        }),
        signal: controller.signal,
      });
    }
    return await fetchImpl(targetUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (err) {
    if (externalSignal?.aborted) {
      throw new LlmAdapterError('ABORTED', 'Request cancelled by user.', { cause: err });
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new LlmAdapterError('TIMEOUT', `Request timed out after ${timeoutMs}ms.`, {
        retryable: true,
        cause: err,
      });
    }
    throw new LlmAdapterError(
      'NETWORK_OR_CORS',
      'Network or CORS error reaching the API endpoint. Try switching routing mode to Relay.',
      { retryable: false, cause: err }
    );
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function callRawChat(params: {
  profile: ApiProfile;
  apiKey: string;
  messages: ChatMessage[];
  tier?: JsonTier;
  jsonSchema?: Record<string, unknown>;
  schemaName?: string;
  options?: LlmCallOptions;
}): Promise<LlmRawResult> {
  const { profile, apiKey, messages, jsonSchema, schemaName, options = {} } = params;
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleepImpl = options.sleepImpl ?? defaultSleep;
  const inputTokensEst = estimateMessagesTokens(messages);

  const caps = profile.capabilities;
  let activeTier: JsonTier = params.tier ?? caps?.jsonTier ?? 1;
  let includeSystemRole = caps?.supportsSystemRole ?? true;
  let includeTemperature = caps?.supportsTemperature ?? true;
  let useMaxCompletionTokens = caps?.usesMaxCompletionTokens ?? false;
  let useRelay = profile.routingMode === 'relay';

  const maxAttempts = Math.max(1, (profile.maxRetries ?? 2) + 1);
  let rateLimitAttempts = 0;

  for (let compatStep = 0; compatStep < 6; compatStep++) {
    const req = buildTargetAndBody({
      profile,
      apiKey,
      messages,
      tier: activeTier,
      jsonSchema,
      schemaName,
      temperature: options.temperature ?? 0.1,
      maxOutputTokens: options.maxOutputTokens ?? 1500,
      includeSystemRole,
      includeTemperature,
      useMaxCompletionTokens,
    });

    const t0 = Date.now();
    let res: Response;
    try {
      res = await executeHttpOnce({
        profile,
        targetUrl: req.targetUrl,
        headers: req.headers,
        payload: req.payload,
        useRelay,
        fetchImpl,
        timeoutMs: profile.timeoutMs || 90_000,
        externalSignal: options.signal,
      });
    } catch (err) {
      if (
        err instanceof LlmAdapterError &&
        err.code === 'NETWORK_OR_CORS' &&
        profile.routingMode === 'auto' &&
        !useRelay
      ) {
        // Automatic browser CORS fallback to stateless relay
        useRelay = true;
        continue;
      }
      if (err instanceof LlmAdapterError && err.retryable && rateLimitAttempts + 1 < maxAttempts) {
        rateLimitAttempts++;
        const backoffMs = Math.min(8000, 500 * 2 ** rateLimitAttempts);
        await sleepImpl(backoffMs);
        compatStep--;
        continue;
      }
      throw err;
    }

    const latencyMs = Date.now() - t0;

    if (res.status === 401 || res.status === 403) {
      const errText = await res.text().catch(() => '');
      throw new LlmAdapterError(
        'AUTH_ERROR',
        `Authentication failed (HTTP ${res.status}). Check your API key and endpoint.${errText ? ` ${errText.slice(0, 180)}` : ''}`,
        { status: res.status }
      );
    }

    if (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) {
      if (rateLimitAttempts + 1 < maxAttempts) {
        rateLimitAttempts++;
        const retryAfter = parseRetryAfterMs(res.headers.get('retry-after'));
        const jitter = Math.floor(Math.random() * 200);
        const delayMs = retryAfter ?? Math.min(10_000, 600 * 2 ** rateLimitAttempts + jitter);
        await sleepImpl(delayMs);
        compatStep--;
        continue;
      }
      throw new LlmAdapterError(
        res.status === 429 ? 'RATE_LIMIT' : 'SERVER_ERROR',
        `Provider returned HTTP ${res.status} after ${rateLimitAttempts + 1} attempts.`,
        { status: res.status, retryable: true }
      );
    }

    if (res.status === 400 || res.status === 422) {
      const errBody = await res.text().catch(() => '');
      const lower = errBody.toLowerCase();

      // Auto-adapt to model/endpoint quirks before failing
      if (includeTemperature && /temperature/.test(lower)) {
        includeTemperature = false;
        continue;
      }
      if (!useMaxCompletionTokens && /max_completion_tokens/.test(lower)) {
        useMaxCompletionTokens = true;
        continue;
      }
      if (includeSystemRole && /system.*(role|message|not supported|invalid)/.test(lower)) {
        includeSystemRole = false;
        continue;
      }
      if (activeTier === 1 && (/response_format|json_schema|responseschema|tool_choice|schema/.test(lower) || !lower)) {
        activeTier = 2;
        continue;
      }
      if (activeTier === 2 && (/response_format|json_object|responsemimetype/.test(lower) || !lower)) {
        activeTier = 3;
        continue;
      }
      throw new LlmAdapterError(
        'BAD_REQUEST',
        `Provider rejected request (HTTP ${res.status}): ${errBody.slice(0, 260)}`,
        { status: res.status }
      );
    }

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new LlmAdapterError(
        'SERVER_ERROR',
        `Provider error (HTTP ${res.status}): ${errBody.slice(0, 260)}`,
        { status: res.status }
      );
    }

    const bodyJson = (await res.json()) as Record<string, unknown>;
    const parsed = parseProviderResponse(profile.kind, bodyJson);
    if (!parsed.text || !parsed.text.trim()) {
      throw new LlmAdapterError('EMPTY_RESPONSE', 'Provider returned an empty response.');
    }

    return {
      text: parsed.text,
      usedTier: activeTier,
      usedRelay: useRelay,
      latencyMs,
      inputTokensEst,
      outputTokensEst: estimateTokens(parsed.text),
      usage: parsed.usage,
    };
  }

  throw new LlmAdapterError('BAD_REQUEST', 'Exhausted automatic compatibility adjustments.');
}

export interface StructuredResult<T> {
  data: T;
  usedTier: JsonTier;
  usedRelay: boolean;
  repairAttempts: number;
  hadThinkingTags: boolean;
  totalInputTokensEst: number;
  totalOutputTokensEst: number;
  latencyMs: number;
}

/**
 * Calls ANY model API and guarantees output passes the supplied Zod schema,
 * negotiating Tier 1 -> 2 -> 3 and performing up to `maxRepairs` targeted repair calls.
 */
export async function generateStructured<T>(params: {
  profile: ApiProfile;
  apiKey: string;
  messages: ChatMessage[];
  schema: ZodType<T, ZodTypeDef, unknown>;
  jsonSchema: Record<string, unknown>;
  schemaName: string;
  maxRepairs?: number;
  options?: LlmCallOptions;
}): Promise<StructuredResult<T>> {
  const { profile, apiKey, schema, jsonSchema, schemaName, maxRepairs = 2, options } = params;

  const schemaHint = `\n\nReturn ONLY a valid compact JSON object matching this schema (no markdown fences, no commentary):\n${JSON.stringify(jsonSchema)}`;
  const initialMessages = params.messages.map((m, idx) =>
    idx === params.messages.length - 1 && m.role === 'user'
      ? { ...m, content: `${m.content}${schemaHint}` }
      : m
  );

  let convo: ChatMessage[] = initialMessages;
  let totalIn = 0;
  let totalOut = 0;
  let totalLatency = 0;
  let hadThinking = false;
  let lastTier: JsonTier = profile.capabilities?.jsonTier ?? 1;
  let usedRelay = false;

  for (let attempt = 0; attempt <= maxRepairs; attempt++) {
    const raw = await callRawChat({
      profile,
      apiKey,
      messages: convo,
      tier: lastTier,
      jsonSchema,
      schemaName,
      options,
    });
    totalIn += raw.usage?.promptTokens ?? raw.inputTokensEst;
    totalOut += raw.usage?.completionTokens ?? raw.outputTokensEst;
    totalLatency += raw.latencyMs;
    lastTier = raw.usedTier;
    usedRelay = raw.usedRelay;

    let extracted;
    try {
      extracted = extractAndParseJson(raw.text);
      hadThinking = hadThinking || extracted.hadThinkingTags;
    } catch (parseErr) {
      if (attempt >= maxRepairs) {
        throw new LlmAdapterError(
          'INVALID_JSON',
          `Model failed to return valid JSON after ${attempt + 1} attempts: ${(parseErr as Error).message}`,
          { cause: parseErr }
        );
      }
      convo = [
        ...initialMessages,
        { role: 'assistant', content: raw.text.slice(0, 1200) },
        {
          role: 'user',
          content: `Your previous output could not be parsed as JSON (${(parseErr as Error).message}). Return ONLY the corrected compact JSON object matching the schema.`,
        },
      ];
      continue;
    }

    const validated = schema.safeParse(extracted.value);
    if (validated.success) {
      return {
        data: validated.data,
        usedTier: lastTier,
        usedRelay,
        repairAttempts: attempt,
        hadThinkingTags: hadThinking,
        totalInputTokensEst: totalIn,
        totalOutputTokensEst: totalOut,
        latencyMs: totalLatency,
      };
    }

    const issueSummary = validated.error.issues
      .slice(0, 8)
      .map((i) => `${i.path.join('.') || '<root>'}: ${i.message}`)
      .join('; ');

    if (attempt >= maxRepairs) {
      throw new LlmAdapterError(
        'SCHEMA_MISMATCH',
        `Model JSON did not match required schema after ${attempt + 1} attempts: ${issueSummary}`
      );
    }

    convo = [
      ...initialMessages,
      { role: 'assistant', content: extracted.rawJson.slice(0, 1500) },
      {
        role: 'user',
        content: `Your JSON failed schema validation: ${issueSummary}. Fix ONLY the schema issues without inventing any new facts, and return ONLY valid compact JSON.`,
      },
    ];
  }

  throw new LlmAdapterError('SCHEMA_MISMATCH', 'Unreachable validation state.');
}

/**
 * 3-step self-test detecting auth, JSON tier (1/2/3), system role, temperature,
 * max_completion_tokens, thinking tags, and latency (~150 tokens total).
 */
export async function probeCapabilities(
  profile: ApiProfile,
  apiKey: string,
  options?: LlmCallOptions
): Promise<ModelCapabilities> {
  const notes: string[] = [];
  let supportsSystemRole = true;
  let supportsTemperature = true;
  let usesMaxCompletionTokens = false;
  let emitsThinkingTags = false;
  let jsonTier: JsonTier = 1;
  let totalLatency = 0;

  const probeSchema: Record<string, unknown> = {
    type: 'object',
    properties: {
      ok: { type: 'boolean' },
      echo: { type: 'string' },
    },
    required: ['ok', 'echo'],
    additionalProperties: false,
  };

  const probeMessages: ChatMessage[] = [
    { role: 'system', content: 'Respond strictly with compact JSON matching the requested schema.' },
    { role: 'user', content: 'Set ok to true and echo to "ready".' },
  ];

  // Try progressively compatible tiers until one succeeds cleanly
  const tiersToTry: JsonTier[] = [1, 2, 3];
  let succeeded = false;

  for (const tier of tiersToTry) {
    try {
      const res = await callRawChat({
        profile: {
          ...profile,
          capabilities: undefined,
        },
        apiKey,
        messages: probeMessages,
        tier,
        jsonSchema: probeSchema,
        schemaName: 'capability_probe',
        options: {
          ...options,
          temperature: 0,
          maxOutputTokens: 120,
        },
      });
      totalLatency = res.latencyMs;
      jsonTier = res.usedTier;
      const { hadThinkingTags } = stripThinkingTags(res.text);
      emitsThinkingTags = hadThinkingTags;
      if (hadThinkingTags) notes.push('Detected reasoning/thinking tags (auto-stripped).');
      if (res.usedRelay) notes.push('Routed via stateless CORS relay.');

      const parsed = extractAndParseJson(res.text);
      if (
        typeof parsed.value === 'object' &&
        parsed.value !== null &&
        (parsed.value as Record<string, unknown>).ok === true
      ) {
        notes.push(`JSON Tier ${jsonTier} verified.`);
        succeeded = true;
        break;
      }
      notes.push(`Tier ${tier} responded without expected JSON payload.`);
    } catch (err) {
      if (err instanceof LlmAdapterError) {
        if (err.code === 'AUTH_ERROR' || err.code === 'ABORTED' || err.code === 'NETWORK_OR_CORS') {
          throw err;
        }
        if (/temperature/i.test(err.message)) supportsTemperature = false;
        if (/max_completion_tokens/i.test(err.message)) usesMaxCompletionTokens = true;
        if (/system/i.test(err.message)) supportsSystemRole = false;
        notes.push(`Tier ${tier} failed: ${err.code}`);
      } else {
        notes.push(`Tier ${tier} failed: ${(err as Error).message}`);
      }
    }
  }

  return {
    reachable: succeeded,
    jsonTier: succeeded ? jsonTier : 3,
    supportsSystemRole,
    supportsTemperature,
    usesMaxCompletionTokens,
    emitsThinkingTags,
    latencyMs: totalLatency,
    testedAt: new Date().toISOString(),
    notes,
  };
}
