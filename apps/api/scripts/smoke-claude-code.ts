/**
 * End-to-end check: one real Claude Code turn inside a fresh OpenSandbox
 * sandbox, driven through the AI SDK harness. Prints the streamed reply and
 * the timings, then deletes the sandbox.
 *
 * Needs `pnpm infra:up` and ANTHROPIC_API_KEY in .env.
 * Run: pnpm --filter api smoke:claude
 */
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createClaudeCode } from '@ai-sdk/harness-claude-code';
import { ConnectionConfig } from '@alibaba-group/opensandbox';
import { createOpenSandboxSession } from '../src/sandbox/opensandbox-session.js';

if (!process.env.ANTHROPIC_API_KEY) {
  console.error('Set ANTHROPIC_API_KEY in .env first.');
  process.exit(1);
}

const started = performance.now();
const elapsed = () => `${((performance.now() - started) / 1000).toFixed(1)}s`;

const agent = new HarnessAgent({
  harness: createClaudeCode({
    auth: 'direct',
    // Commands in the sandbox run as root, and Claude Code refuses to skip
    // permission prompts as root unless told it is inside a sandbox. The
    // container is the isolation boundary here.
    env: { IS_SANDBOX: '1' },
  }),
  model: process.env.SMOKE_MODEL ?? 'claude-haiku-5-5',
  // Files live in /workspace/app, whichever agent works on them.
  sandboxConfig: { workDir: 'app' },
});

console.log('Creating sandbox...');
const sandboxSession = await createOpenSandboxSession({
  connectionConfig: new ConnectionConfig({
    domain: process.env.OPEN_SANDBOX_DOMAIN ?? 'localhost:8090',
  }),
  image: 'node:24-bookworm-slim',
  // The Claude Code bridge listens on the first port; 8080 is for previews.
  ports: [4100, 8080],
});
console.log(`Sandbox ${sandboxSession.id} ready after ${elapsed()}`);

try {
  // Claude Code's bootstrap installs its bridge with pnpm. The stock node:24
  // image only ships Corepack, so turn pnpm on first. (The project's own
  // sandbox image will come with pnpm built in.)
  const pnpm = await sandboxSession.run({
    command: 'corepack enable pnpm && pnpm --version',
    env: { COREPACK_ENABLE_DOWNLOAD_PROMPT: '0' },
  });
  if (pnpm.exitCode !== 0) throw new Error(`pnpm setup failed: ${pnpm.stderr}`);

  console.log('Starting Claude Code inside the sandbox...');
  const session = await agent.createSession({ sandboxSession });
  console.log(`Agent session ready after ${elapsed()}\n`);

  try {
    const result = await agent.stream({
      session,
      prompt:
        'Create a file named hello.txt containing "Hello from the sandbox". ' +
        'Then reply with one short sentence.',
    });

    let firstText: string | undefined;
    for await (const part of result.stream) {
      if (part.type === 'text-delta') {
        firstText ??= elapsed();
        process.stdout.write(part.text);
      } else if (part.type === 'tool-call') {
        console.log(`[tool call] ${part.toolName}`);
      }
    }

    console.log(
      `\n\nFirst text after ${firstText}; turn done after ${elapsed()}`,
    );
    const file = await sandboxSession.readTextFile({ path: 'app/hello.txt' });
    console.log(`app/hello.txt in the sandbox: ${JSON.stringify(file)}`);
  } finally {
    await session.destroy();
  }
} finally {
  await sandboxSession.destroy();
}
