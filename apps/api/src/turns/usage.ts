import type { LanguageModelUsage } from 'ai';

/**
 * Anthropic's prices in USD per million tokens, from
 * https://platform.claude.com/docs/en/about-claude/pricing (checked
 * 2026-11-29): base input, 5-minute cache writes, cache reads, output.
 * Estimates: Haiku 5.5's are its prices for prompts up to 100K tokens, and
 * every cache write counts as a 5-minute one.
 */
const PRICES: Record<
  string,
  { input: number; cacheWrite: number; cacheRead: number; output: number }
> = {
  'claude-opus-5-5': { input: 4, cacheWrite: 5, cacheRead: 0.2, output: 20 },
  'claude-sonnet-5-5': {
    input: 2,
    cacheWrite: 2.5,
    cacheRead: 0.1,
    output: 10,
  },
  'claude-haiku-5-5': {
    input: 0.1,
    cacheWrite: 0.125,
    cacheRead: 0.01,
    output: 0.5,
  },
};

/** What one turn used, kept in the reply's metadata. */
export type TurnUsage = {
  /** All input tokens, cache reads and writes included. */
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd?: number;
};

/**
 * The tokens and cost of a finished turn. The cost is computed the same way
 * for every agent: tokens times the published prices above. (Claude Code
 * also reports a cost, but its own price table can lag: for a Haiku 5.5 turn
 * it reported about ten times the published price. Pi reports none.)
 */
export function measureUsage(
  model: string,
  usage: LanguageModelUsage,
): TurnUsage {
  const tokens = {
    inputTokens: usage.inputTokens ?? 0,
    outputTokens: usage.outputTokens ?? 0,
    cacheReadTokens: usage.inputTokenDetails?.cacheReadTokens ?? 0,
    cacheWriteTokens: usage.inputTokenDetails?.cacheWriteTokens ?? 0,
  };
  const costUsd = estimateCost(model, tokens);
  return costUsd === undefined ? tokens : { ...tokens, costUsd };
}

/** Tokens times prices. Pi's model ids carry a provider: anthropic/... */
export function estimateCost(
  model: string,
  tokens: Omit<TurnUsage, 'costUsd'>,
): number | undefined {
  const price = PRICES[model.replace(/^anthropic\//, '')];
  if (!price) return undefined;
  const uncached = Math.max(
    0,
    tokens.inputTokens - tokens.cacheReadTokens - tokens.cacheWriteTokens,
  );
  return (
    (uncached * price.input +
      tokens.cacheWriteTokens * price.cacheWrite +
      tokens.cacheReadTokens * price.cacheRead +
      tokens.outputTokens * price.output) /
    1_000_000
  );
}
