import { MessageFooter } from '@/components/ui/message';
import { useCatalog } from '@/lib/chats';

/** What the API puts in a reply's metadata (see TurnsService there). */
export type ReplyMetadata = {
  harness?: string;
  model?: string;
  stopped?: 'user' | 'shutdown';
  /** Why the turn failed, when it did. */
  failed?: string;
  /** A reply continued after a question counts both turns, not the wait. */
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
    `${metadata.failed ? 'Failed after' : 'Worked for'} ${formatDuration(timing.totalMs)}`,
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

/**
 * What the chat has cost so far: the sum of its replies' costs, for the chat
 * header. It updates when a turn ends, as the chat is reloaded then.
 */
export function ChatCost({ messages }: { messages: { metadata?: unknown }[] }) {
  let costUsd = 0;
  let tokens = 0;
  let replies = 0;
  for (const message of messages) {
    const usage = (message.metadata as ReplyMetadata | undefined)?.usage;
    if (usage?.costUsd === undefined) continue;
    costUsd += usage.costUsd;
    tokens += usage.inputTokens + usage.outputTokens;
    replies += 1;
  }
  if (replies === 0) return null;
  return (
    <span
      className="text-xs text-muted-foreground tabular-nums"
      title={`This chat so far: ${replies} ${replies === 1 ? 'reply' : 'replies'}, ${formatCount(tokens)} tokens`}
    >
      {formatUsd(costUsd)}
    </span>
  );
}

/** 5400 → 5.4s, 42000 → 42s, 72000 → 1m 12s */
function formatDuration(ms: number): string {
  if (ms < 9_950) return `${(ms / 1000).toFixed(1)}s`;
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** 12345 → 12.3k */
function formatCount(count: number): string {
  return count < 1000 ? String(count) : `${(count / 1000).toFixed(1)}k`;
}

/** Cents get two decimals; fractions of a cent get four. */
function formatUsd(usd: number): string {
  return `$${usd >= 0.01 ? usd.toFixed(2) : usd.toFixed(4)}`;
}
