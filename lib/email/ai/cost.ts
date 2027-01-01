import { AI_MODELS } from "@/lib/email/system/settings";

export type UsageLike = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
};

export function modelPrice(model: string) {
  return AI_MODELS.find((m) => m.id === model) ?? AI_MODELS[0];
}

/** Actual cost in USD from the API's usage block. */
export function costOf(model: string, usage: UsageLike): number {
  const p = modelPrice(model);
  const usd =
    ((usage.input_tokens ?? 0) * p.inputPerMTok +
      (usage.output_tokens ?? 0) * p.outputPerMTok +
      (usage.cache_read_input_tokens ?? 0) * p.cacheReadPerMTok +
      (usage.cache_creation_input_tokens ?? 0) * p.cacheWritePerMTok) /
    1_000_000;
  return Math.round(usd * 1_000_000) / 1_000_000;
}

/** Rough token count for Swedish/English text (about 3.5 characters per token). */
export function estimateTokens(chars: number): number {
  return Math.ceil(chars / 3.5);
}

/**
 * Estimate before the call: the stable part (instructions + knowledge) is assumed to be a cache
 * read after the first call of the day, the per-conversation part is normal input, and the output
 * (thinking + JSON reply) is assumed at about 1 500 tokens.
 */
export function estimateCost(model: string, stableChars: number, dynamicChars: number, outputTokens = 1500): number {
  return costOf(model, {
    cache_read_input_tokens: estimateTokens(stableChars),
    input_tokens: estimateTokens(dynamicChars),
    output_tokens: outputTokens,
  });
}
