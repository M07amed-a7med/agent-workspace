/**
 * Measures time to first token, sandbox start and cost per turn, against the
 * running app (`pnpm dev`, or Docker Compose). Each run creates a chat, which gets
 * a new sandbox, sends two small coding tasks, reads the numbers the API
 * saved with each reply (see TurnTiming and usage.ts), and deletes the chat.
 *
 *   pnpm --filter api measure          2 runs for each agent and model
 *   pnpm --filter api measure 3        3 runs
 *
 * It spends real tokens: about $0.10 for the default 2 runs.
 */
import { randomUUID } from 'node:crypto';

// The web app's /api, which reaches the API in both setups.
const API = process.env.API_URL ?? 'http://localhost:5173/api';
const RUNS = Number(process.argv[2] ?? 2);

const AGENTS = [
  { harness: 'claude-code', model: 'claude-haiku-5-5' },
  { harness: 'claude-code', model: 'claude-sonnet-5-5' },
  { harness: 'pi', model: 'anthropic/claude-haiku-5-5' },
  { harness: 'pi', model: 'anthropic/claude-sonnet-5-5' },
];

/** The first turn starts the sandbox; the second reuses it. */
const TURNS = [
  {
    name: 'new chat',
    text: 'Add a button to src/App.tsx that counts clicks. Keep the change small.',
  },
  { name: 'follow-up', text: 'Make that button blue.' },
];

type Reply = {
  metadata?: {
    timing?: {
      sandboxReadyMs?: number;
      firstTokenMs?: number;
      totalMs: number;
    };
    usage?: { inputTokens: number; outputTokens: number; costUsd?: number };
  };
};

type Row = {
  agent: string;
  turn: string;
  sandboxMs: number;
  firstTokenMs: number;
  totalMs: number;
  tokens: number;
  costUsd: number;
};

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json' },
  });
  if (!response.ok) {
    throw new Error(
      `${init?.method ?? 'GET'} ${path}: ${response.status} ${await response.text()}`,
    );
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

const rows: Row[] = [];
for (const { harness, model } of AGENTS) {
  for (let run = 1; run <= RUNS; run++) {
    const chat = await call<{ id: string }>('/chats', {
      method: 'POST',
      body: JSON.stringify({ title: 'Measurement', harness, model }),
    });
    try {
      for (const turn of TURNS) {
        const message = {
          id: randomUUID(),
          role: 'user',
          parts: [{ type: 'text', text: turn.text }],
        };
        // The reply streams back as Server-Sent Events; read it to the end.
        const response = await fetch(`${API}/chats/${chat.id}/messages`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ message }),
        });
        if (!response.ok) throw new Error(`Turn failed: ${response.status}`);
        await response.text();

        const { messages } = await call<{ messages: Reply[] }>(
          `/chats/${chat.id}`,
        );
        const { timing, usage } = messages.at(-1)?.metadata ?? {};
        if (!timing || !usage)
          throw new Error('The reply has no timing or usage.');
        rows.push({
          agent: `${harness} ${model.replace('anthropic/', '')}`,
          turn: turn.name,
          sandboxMs: timing.sandboxReadyMs ?? NaN,
          firstTokenMs: timing.firstTokenMs ?? NaN,
          totalMs: timing.totalMs,
          tokens: usage.inputTokens + usage.outputTokens,
          costUsd: usage.costUsd ?? NaN,
        });
        console.log(JSON.stringify(rows.at(-1)));
      }
    } finally {
      await call(`/chats/${chat.id}`, { method: 'DELETE' });
    }
  }
}

// Medians per agent and turn, as a Markdown table.
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
};
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

console.log(`\n${RUNS} runs each, medians:\n`);
console.log(
  '| Agent and model | Turn | Sandbox ready | First token | Whole turn | Tokens | Cost |',
);
console.log('|---|---|---|---|---|---|---|');
for (const agent of new Set(rows.map((row) => row.agent))) {
  for (const turn of TURNS) {
    const group = rows.filter(
      (row) => row.agent === agent && row.turn === turn.name,
    );
    const pick = (key: keyof Row) =>
      median(group.map((row) => row[key] as number));
    console.log(
      `| ${agent} | ${turn.name} | ${seconds(pick('sandboxMs'))} | ${seconds(pick('firstTokenMs'))} | ` +
        `${seconds(pick('totalMs'))} | ${(pick('tokens') / 1000).toFixed(1)}k | $${pick('costUsd').toFixed(4)} |`,
    );
  }
}
