import { ConnectionConfig } from '@alibaba-group/opensandbox';
import {
  createOpenSandboxSession,
  type OpenSandboxSession,
} from '../src/sandbox/opensandbox-session.js';

// Checks the project's sandbox image (infra/sandbox-image) in a real sandbox.
// Needs `pnpm infra:up` and `pnpm sandbox:image` first.

/** Fetches a URL until it answers, or gives up after `timeoutMs`. */
async function fetchWhenReady(url: string, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const response = await fetch(url);
      if (response.ok) return response;
    } catch {
      // The dev server is still starting.
    }
    if (Date.now() > deadline) throw new Error(`${url} did not answer`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

describe('sandbox image (live)', () => {
  let session: OpenSandboxSession;

  beforeAll(async () => {
    const started = performance.now();
    session = await createOpenSandboxSession({
      connectionConfig: new ConnectionConfig({
        domain: process.env.OPEN_SANDBOX_DOMAIN ?? 'localhost:8090',
      }),
      image: 'agent-workspace-sandbox:local',
      entrypoint: ['sandbox-dev-server'],
      ports: [4100, 8080],
    });
    console.log(
      `sandbox ready in ${Math.round(performance.now() - started)} ms`,
    );
  });

  afterAll(async () => {
    await session?.destroy();
  });

  it('serves the starter app on port 8080 without any setup', async () => {
    const started = performance.now();
    const { url } = await session.getPortEndpoint({ port: 8080 });

    const html = await (await fetchWhenReady(url, 30_000)).text();

    console.log(
      `preview answered in ${Math.round(performance.now() - started)} ms`,
    );
    expect(html).toContain('<div id="root"></div>');
  });

  it('has pnpm and the baked Claude Code setup', async () => {
    const result = await session.run({
      command:
        'pnpm --version && ls -a ~/.ai-sdk-harness/.harness-bootstrap/claude-code/',
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('12.23.0');
    expect(result.stdout).toMatch(/\.bootstrap-[0-9a-f]+\.ok/);
  });

  it('has the command-line tools agents reach for', async () => {
    const result = await session.run({
      command:
        'git --version && ps --version && python3 --version && file --version',
    });

    expect(result.exitCode).toBe(0);
  });

  it('contains no API keys', async () => {
    const result = await session.run({
      command: "env | grep -i -E 'anthropic|api_key|token' || true",
    });

    expect(result.stdout).toBe('');
  });
});
