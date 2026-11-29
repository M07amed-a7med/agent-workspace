import type { LanguageModelUsage } from 'ai';
import { estimateCost, measureUsage } from './usage.js';

const tokens = (
  input: number,
  output: number,
  cacheRead = 0,
  cacheWrite = 0,
) => ({
  inputTokens: input,
  outputTokens: output,
  cacheReadTokens: cacheRead,
  cacheWriteTokens: cacheWrite,
});

describe('estimateCost', () => {
  it('prices input, cache writes, cache reads and output separately', () => {
    // Sonnet 5.5: $2 input, $2.50 cache writes, $0.10 cache reads, $10 output.
    // 1M input = 200k uncached + 300k written + 500k read.
    expect(
      estimateCost(
        'claude-sonnet-5-5',
        tokens(1_000_000, 100_000, 500_000, 300_000),
      ),
    ).toBeCloseTo(0.2 * 2 + 0.3 * 2.5 + 0.5 * 0.1 + 0.1 * 10);
  });

  it("reads Pi's provider/model ids, and knows nothing of other models", () => {
    expect(
      estimateCost('anthropic/claude-haiku-5-5', tokens(1_000_000, 1_000_000)),
    ).toBeCloseTo(0.1 + 0.5);
    expect(estimateCost('gpt-5', tokens(10, 10))).toBeUndefined();
  });
});

describe('measureUsage', () => {
  const usage = {
    inputTokens: 1_000,
    inputTokenDetails: {
      noCacheTokens: 400,
      cacheReadTokens: 600,
      cacheWriteTokens: 0,
    },
    outputTokens: 50,
    outputTokenDetails: { textTokens: 50, reasoningTokens: 0 },
    totalTokens: 1_050,
  } as LanguageModelUsage;

  it('counts the tokens and prices them', () => {
    const measured = measureUsage('anthropic/claude-opus-5-5', usage);
    expect(measured).toMatchObject(tokens(1_000, 50, 600, 0));
    // Opus 5.5: 400 × $4 + 600 × $0.20 + 50 × $20, per million.
    expect(measured.costUsd).toBeCloseTo((400 * 4 + 600 * 0.2 + 50 * 20) / 1e6);
  });
});
