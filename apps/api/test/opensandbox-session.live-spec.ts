import { networkInterfaces } from 'node:os';
import { ConnectionConfig } from '@alibaba-group/opensandbox';
import {
  createOpenSandboxSession,
  resumeOpenSandboxSession,
  type OpenSandboxSession,
} from '../src/sandbox/opensandbox-session.js';

// Runs the adapter against a real OpenSandbox server.
// Needs `pnpm infra:up` first; run with `pnpm --filter api test:live`.

const connectionConfig = new ConnectionConfig({
  domain: process.env.OPEN_SANDBOX_DOMAIN ?? 'localhost:8090',
});
/** Through the OpenSandbox server, as the API container does. */
const serverProxyConfig = new ConnectionConfig({
  domain: process.env.OPEN_SANDBOX_DOMAIN ?? 'localhost:8090',
  useServerProxy: true,
});
const ports = [4100, 8080];

/** Reads a process stream until it contains `marker`. */
async function readUntil(stream: ReadableStream<Uint8Array>, marker: string) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = '';
  while (!text.includes(marker)) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
  }
  reader.releaseLock();
  return text;
}

/** This machine's addresses on its networks, such as its Wi-Fi address. */
function networkAddresses(): string[] {
  return Object.values(networkInterfaces()).flatMap((infos = []) =>
    infos
      .filter((info) => info.family === 'IPv4' && !info.internal)
      .map((info) => info.address),
  );
}

describe('OpenSandbox session (live)', () => {
  let session: OpenSandboxSession;

  beforeAll(async () => {
    session = await createOpenSandboxSession({
      connectionConfig,
      image: 'node:24-bookworm-slim',
      ports,
    });
  });

  afterAll(async () => {
    await session?.destroy();
  });

  it('writes, reads, lists and deletes files', async () => {
    await session.writeTextFile({ path: 'app/notes.txt', content: 'a\nb\nc' });
    await session.writeBinaryFile({
      path: 'app/data.bin',
      content: new Uint8Array([1, 2, 3]),
    });

    expect(await session.readTextFile({ path: 'app/notes.txt' })).toBe(
      'a\nb\nc',
    );
    expect(
      await session.readTextFile({ path: 'app/notes.txt', startLine: 2 }),
    ).toBe('b\nc');
    expect(await session.readBinaryFile({ path: 'app/data.bin' })).toEqual(
      new Uint8Array([1, 2, 3]),
    );
    expect(await session.stat({ path: 'app' })).toMatchObject({
      type: 'directory',
    });
    const entries = await session.listDirectory({ path: 'app' });
    expect(entries?.map((e) => e.name).sort()).toEqual([
      'data.bin',
      'notes.txt',
    ]);

    expect(await session.deleteFile({ path: 'app/data.bin' })).toBe(true);
    expect(await session.deleteFile({ path: 'app/data.bin' })).toBe(false);
    expect(await session.readTextFile({ path: 'app/missing.txt' })).toBeNull();
  });

  it('runs commands in the working directory with extra env', async () => {
    const result = await session.run({
      command: 'pwd; echo "$GREETING"; exit 7',
      env: { GREETING: 'hi' },
    });

    expect(result).toEqual({
      exitCode: 7,
      stdout: '/workspace\nhi\n',
      stderr: '',
    });
  });

  it('reaches spawned servers on direct and proxied ports, from this machine only', async () => {
    const serve = (port: number) =>
      session.spawn({
        command:
          `node -e "require('http').createServer((q, s) => s.end('port ${port}'))` +
          `.listen(${port}, () => console.log('listening'))"`,
      });
    const direct = await serve(8080);
    const proxied = await serve(4100);
    await readUntil(direct.stdout, 'listening');
    await readUntil(proxied.stdout, 'listening');

    for (const port of ports) {
      const { url, headers } = await session.getPortEndpoint({ port });
      const response = await fetch(url, { headers });
      expect(await response.text()).toBe(`port ${port}`);

      // Docker publishes sandbox ports on 127.0.0.1 only (publish_host), so
      // the same port on this machine's network addresses doesn't answer.
      for (const address of networkAddresses()) {
        const fromNetwork = new URL(url);
        fromNetwork.hostname = address;
        await expect(
          fetch(fromNetwork, { headers, signal: AbortSignal.timeout(2_000) }),
        ).rejects.toThrow();
      }
    }

    await direct.kill();
    await proxied.kill();
    expect((await direct.wait()).exitCode).not.toBe(0);
  });

  it('reaches the sandbox through the OpenSandbox server, as the API container does', async () => {
    const viaServer = await resumeOpenSandboxSession({
      connectionConfig: serverProxyConfig,
      sandboxId: session.id,
      ports,
    });
    // Commands (and files) go through the server too.
    expect(await viaServer.run({ command: 'echo through the server' })).toEqual(
      { exitCode: 0, stdout: 'through the server\n', stderr: '' },
    );

    const server = await viaServer.spawn({
      command:
        `node -e "require('http').createServer((q, s) => s.end('port 4100'))` +
        `.listen(4100, () => console.log('listening'))"`,
    });
    await readUntil(server.stdout, 'listening');
    const { url, headers } = await viaServer.getPortEndpoint({ port: 4100 });
    expect(url).toContain(`/sandboxes/${session.id}/proxy/4100`);
    const response = await fetch(url, { headers });
    expect(await response.text()).toBe('port 4100');

    // The browser still gets the preview port Docker publishes on 127.0.0.1.
    expect(await viaServer.getHostPortUrl(8080)).toMatch(
      /^http:\/\/127\.0\.0\.1:\d+$/,
    );
    await server.kill();
  });

  it('keeps files across stop and resume', async () => {
    await session.writeTextFile({
      path: 'app/keep.txt',
      content: 'still here',
    });

    await session.stop();
    session = await resumeOpenSandboxSession({
      connectionConfig,
      sandboxId: session.id,
      ports,
    });

    expect(await session.readTextFile({ path: 'app/keep.txt' })).toBe(
      'still here',
    );
  });
});
