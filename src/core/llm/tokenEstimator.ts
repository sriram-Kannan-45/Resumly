import type { ChatMessage, CostConfig } from './types';

/**
 * Conservative cross-model token approximation (~3.6 chars per token for English/JSON).
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 3.6));
}

export function estimateMessagesTokens(messages: ChatMessage[]): number {
  let total = 0;
  for (const m of messages) {
    total += estimateTokens(m.content) + 4; // role + framing overhead
  }
  return total;
}

export function estimateCostUsd(
  inputTokens: number,
  outputTokens: number,
  costConfig?: CostConfig
): number | null {
  if (!costConfig) return null;
  if (costConfig.inputUsdPer1M === null && costConfig.outputUsdPer1M === null) return null;
  const inCost = ((costConfig.inputUsdPer1M ?? 0) * inputTokens) / 1_000_000;
  const outCost = ((costConfig.outputUsdPer1M ?? 0) * outputTokens) / 1_000_000;
  return inCost + outCost;
}
