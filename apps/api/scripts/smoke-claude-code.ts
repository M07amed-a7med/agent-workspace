/**
 * End-to-end check: one real Claude Code turn inside a fresh OpenSandbox
 * sandbox, driven through the AI SDK harness. Prints the streamed reply and
 * the timings, then deletes the sandbox.
 *
 * Needs `pnpm infra:up` (which starts the key proxy too) and
 * ANTHROPIC_API_KEY in .env.
 * Run: pnpm --filter api smoke:claude
 */
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createClaudeCode } from '@ai-sdk/harness-claude-code';
import { ConnectionConfig } from '@alibaba-group/opensandbox';
import { sendToKeyProxy } from '../src/sandbox/key-proxy.js';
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
    env: {
      IS_SANDBOX: '1',
      // As in the app: Anthropic through the key proxy, so the sandbox only
      // gets a placeholder key.
      ANTHROPIC_BASE_URL:
        process.env.KEY_PROXY_SANDBOX_URL ?? 'http://key-proxy:8095',
    },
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
  // Built by `pnpm sandbox:image`, with Claude Code's setup already baked in.
  image: process.env.SANDBOX_IMAGE ?? 'agent-workspace-sandbox:local',
  entrypoint: ['sandbox-dev-server'],
  // The Claude Code bridge listens on the first port; 8080 is for previews.
  ports: [4100, 8080],
  addRequestTransformations: sendToKeyProxy({
    url: process.env.KEY_PROXY_URL ?? 'http://localhost:8095',
    token: process.env.OPEN_SANDBOX_API_KEY ?? '',
  }),
});
console.log(`Sandbox ${sandboxSession.id} ready after ${elapsed()}`);

try {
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
