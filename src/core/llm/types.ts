export type ProviderKind = 'openai-compatible' | 'anthropic' | 'gemini';

export type JsonTier = 1 | 2 | 3;

export type RoutingMode = 'auto' | 'direct' | 'relay';

export interface ProviderPreset {
  id: string;
  label: string;
  kind: ProviderKind;
  defaultBaseUrl: string;
  exampleModel: string;
  authHeader: string;
  authPrefix: string;
  defaultSupportsStrictSchema: boolean;
  browserCorsLikely: boolean;
  notes: string;
}

export interface ModelCapabilities {
  reachable: boolean;
  jsonTier: JsonTier;
  supportsSystemRole: boolean;
  supportsTemperature: boolean;
  usesMaxCompletionTokens: boolean;
  emitsThinkingTags: boolean;
  latencyMs: number;
  testedAt: string;
  notes: string[];
}

export interface CostConfig {
  inputUsdPer1M: number | null;
  outputUsdPer1M: number | null;
}

export interface ApiProfile {
  id: string;
  label: string;
  presetId: string;
  kind: ProviderKind;
  baseUrl: string;
  modelId: string;
  authHeader: string;
  authPrefix: string;
  extraHeaders?: Record<string, string>;
  routingMode: RoutingMode;
  relayUrl: string;
  timeoutMs: number;
  maxRetries: number;
  capabilities?: ModelCapabilities;
  costConfig?: CostConfig;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmCallOptions {
  temperature?: number;
  maxOutputTokens?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
}

export interface LlmRawResult {
  text: string;
  usedTier: JsonTier;
  usedRelay: boolean;
  latencyMs: number;
  inputTokensEst: number;
  outputTokensEst: number;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
  };
}

export class LlmAdapterError extends Error {
  readonly code:
    | 'AUTH_ERROR'
    | 'RATE_LIMIT'
    | 'NETWORK_OR_CORS'
    | 'TIMEOUT'
    | 'ABORTED'
    | 'BAD_REQUEST'
    | 'SERVER_ERROR'
    | 'INVALID_JSON'
    | 'SCHEMA_MISMATCH'
    | 'EMPTY_RESPONSE';
  readonly status?: number;
  readonly retryable: boolean;

  constructor(
    code: LlmAdapterError['code'],
    message: string,
    opts?: { status?: number; retryable?: boolean; cause?: unknown }
  ) {
    super(message, opts?.cause ? { cause: opts.cause } : undefined);
    this.name = 'LlmAdapterError';
    this.code = code;
    this.status = opts?.status;
    this.retryable = opts?.retryable ?? false;
  }
}
