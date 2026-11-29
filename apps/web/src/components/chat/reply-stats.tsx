import { MessageFooter } from '@/components/ui/message';
import { useCatalog } from '@/lib/chats';

/** What the API puts in a reply's metadata (see TurnsService there). */
export type ReplyMetadata = {
  harness?: string;
  model?: string;
  stopped?: 'user' | 'shutdown';
  timing?: { sandboxReadyMs?: number; firstTokenMs?: number; totalMs: number };
  usage?: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    costUsd?: number;
  };
};

/**
 * Under a finished reply: the agent and model, tokens, cost and time taken.
 * Hovering shows the time to the first token and the token breakdown.
 */
export function ReplyStats({ metadata }: { metadata: ReplyMetadata }) {
  const harness = useCatalog().data?.find(
    (entry) => entry.id === metadata.harness,
  );
  const model = harness?.models.find((entry) => entry.id === metadata.model);
  const { timing, usage } = metadata;
  if (!timing) return null;

  const facts = [
    harness && model ? `${harness.label} · ${model.label}` : metadata.model,
    usage && `${formatCount(usage.inputTokens + usage.outputTokens)} tokens`,
    usage?.costUsd !== undefined && formatUsd(usage.costUsd),
    `${(timing.totalMs / 1000).toFixed(1)} s`,
  ].filter(Boolean);

  const details = [
    timing.firstTokenMs !== undefined &&
      `First output after ${(timing.firstTokenMs / 1000).toFixed(1)} s`,
    timing.sandboxReadyMs !== undefined &&
      `sandbox ready after ${(timing.sandboxReadyMs / 1000).toFixed(1)} s`,
    usage &&
      `${usage.inputTokens.toLocaleString()} input tokens (${usage.cacheReadTokens.toLocaleString()} read from cache, ${usage.cacheWriteTokens.toLocaleString()} written)`,
    usage && `${usage.outputTokens.toLocaleString()} output tokens`,
  ].filter(Boolean);

  return (
    <MessageFooter className="px-0 font-normal" title={details.join('\n')}>
      {facts.join(' · ')}
    </MessageFooter>
  );
}

/** 12345 → 12.3k */
function formatCount(count: number): string {
  return count < 1000 ? String(count) : `${(count / 1000).toFixed(1)}k`;
}

/** Cents get two decimals; fractions of a cent get four. */
function formatUsd(usd: number): string {
  return `$${usd >= 0.01 ? usd.toFixed(2) : usd.toFixed(4)}`;
}
