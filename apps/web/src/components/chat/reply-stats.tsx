import { CoinsIcon, TimerIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from '@/components/ui/hover-card';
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
  usage?: Usage;
};

type Usage = {
  /** All input tokens, cache reads and writes included. */
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd?: number;
};

/**
 * Under a finished reply: how long the agent worked, and its tokens and
 * cost. Hovering or focusing either one shows the details.
 */
export function ReplyStats({
  metadata,
  askedQuestions,
}: {
  metadata: ReplyMetadata;
  /** The reply paused for the user's answers at least once. */
  askedQuestions: boolean;
}) {
  const harness = useCatalog().data?.find(
    (entry) => entry.id === metadata.harness,
  );
  const modelLabel =
    harness?.models.find((entry) => entry.id === metadata.model)?.label ??
    metadata.model;
  const { timing, usage, failed } = metadata;
  if (!timing) return null;
  const time = formatDuration(timing.totalMs);

  return (
    <MessageFooter className="gap-4 px-0 font-normal">
      <Stat
        icon={<TimerIcon />}
        label={failed ? `Failed after ${time}` : `Worked for ${time}`}
      >
        <Timings
          rows={[
            ['Sandbox ready', timing.sandboxReadyMs],
            ['First output', timing.firstTokenMs],
            [failed ? 'Failed after' : 'Worked for', timing.totalMs],
          ]}
        />
        {askedQuestions && (
          <p className="mt-2 text-xs text-muted-foreground">
            Not counting the wait for your answers.
          </p>
        )}
      </Stat>
      {usage && (
        <Stat
          icon={<CoinsIcon />}
          label={[
            `${formatCount(usage.inputTokens + usage.outputTokens)} tokens`,
            usage.costUsd !== undefined && formatUsd(usage.costUsd),
          ]
            .filter(Boolean)
            .join(' · ')}
        >
          <UsageTable
            usage={usage}
            agent={harness?.label}
            model={modelLabel ?? 'Model'}
          />
        </Stat>
      )}
    </MessageFooter>
  );
}

/** One fact under a reply, with its details in a card on hover or focus. */
function Stat({
  icon,
  label,
  children,
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
}) {
  return (
    <HoverCard openDelay={150} closeDelay={100}>
      <HoverCardTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-1.5 rounded-sm tabular-nums outline-none hover:text-foreground focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 [&_svg]:size-3.5"
        >
          {icon}
          {label}
        </button>
      </HoverCardTrigger>
      <HoverCardContent align="start" className="w-auto min-w-52">
        {children}
      </HoverCardContent>
    </HoverCard>
  );
}

/** Times from the message reaching the API, skipping the unknown ones. */
function Timings({ rows }: { rows: [string, number | undefined][] }) {
  return (
    <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-xs tabular-nums">
      {rows.map(
        ([label, ms]) =>
          ms !== undefined && (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-right">{formatDuration(ms)}</dd>
            </div>
          ),
      )}
    </dl>
  );
}

/**
 * The reply's tokens by kind, and their cost: uncached input, cache reads
 * and writes, and output, each priced from the model's published prices.
 */
function UsageTable({
  usage,
  agent,
  model,
}: {
  usage: Usage;
  agent?: string;
  model: string;
}) {
  const uncached = Math.max(
    0,
    usage.inputTokens - usage.cacheReadTokens - usage.cacheWriteTokens,
  );
  return (
    <div className="flex flex-col gap-2 text-xs">
      <div className="flex items-baseline justify-between gap-6">
        <span className="font-medium">Usage for this reply</span>
        {agent && <span className="text-muted-foreground">{agent}</span>}
      </div>
      <table className="tabular-nums">
        <thead className="text-muted-foreground">
          <tr>
            <th className="pr-4 text-left font-normal">Model</th>
            <th className="px-2 text-right font-normal">In</th>
            <th className="px-2 text-right font-normal">Cache R/W</th>
            <th className="px-2 text-right font-normal">Out</th>
            <th className="pl-2 text-right font-normal">Cost</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="pt-1 pr-4">{model}</td>
            <td className="px-2 pt-1 text-right">{formatCount(uncached)}</td>
            <td className="px-2 pt-1 text-right">
              {formatCount(usage.cacheReadTokens)} /{' '}
              {formatCount(usage.cacheWriteTokens)}
            </td>
            <td className="px-2 pt-1 text-right">
              {formatCount(usage.outputTokens)}
            </td>
            <td className="pt-1 pl-2 text-right">
              {usage.costUsd === undefined ? '–' : formatUsd(usage.costUsd)}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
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

/** 30 → <0.1s, 5400 → 5.4s, 42000 → 42s, 72000 → 1m 12s */
function formatDuration(ms: number): string {
  if (ms < 50) return '<0.1s';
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
