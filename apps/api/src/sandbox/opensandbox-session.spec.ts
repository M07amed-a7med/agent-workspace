import { SandboxApiException, type Sandbox } from '@alibaba-group/opensandbox';
import { wrapOpenSandbox } from './opensandbox-session.js';

// Unit tests against a fake OpenSandbox handle: no server or Docker needed.
// test/opensandbox-session.live-spec.ts runs the same session for real.

const notFound = () =>
  new SandboxApiException({ message: 'not found', statusCode: 404 });

const execution = ({
  stdout = [] as string[],
  stderr = [] as string[],
  exitCode = 0,
}) => ({
  logs: {
    stdout: stdout.map((text) => ({ text, timestamp: 0 })),
    stderr: stderr.map((text) => ({ text, timestamp: 0 })),
  },
  result: [],
  exitCode,
});

const fileInfo = (path: string, type: 'file' | 'directory', size: number) => ({
  [path]: { path, type, size },
});

function fakeSandbox(overrides: {
  commands?: Partial<Sandbox['commands']>;
  files?: Partial<Sandbox['files']>;
  getEndpoint?: Sandbox['getEndpoint'];
  getSandboxEndpoint?: Sandbox['sandboxes']['getSandboxEndpoint'];
  useServerProxy?: boolean;
}) {
  return {
    id: 'sbx-1',
    commands: overrides.commands ?? {},
    files: overrides.files ?? {},
    getEndpoint: overrides.getEndpoint,
    sandboxes: { getSandboxEndpoint: overrides.getSandboxEndpoint },
    connectionConfig: {
      apiKey: 'server-key',
      useServerProxy: overrides.useServerProxy ?? false,
    },
  } as unknown as Sandbox;
}

describe('wrapOpenSandbox', () => {
  it('runs commands from the working directory and reports the exit code', async () => {
    const run = vi
      .fn()
      .mockResolvedValue(
        execution({ stdout: ['a\n', 'b\n'], stderr: ['oops\n'], exitCode: 2 }),
      );
    const session = wrapOpenSandbox(fakeSandbox({ commands: { run } }), {
      ports: [4100],
    });

    const result = await session.run({
      command: 'ls',
      workingDirectory: 'app',
      env: { A: '1' },
    });

    expect(run).toHaveBeenCalledWith(
      'ls',
      { workingDirectory: '/workspace/app', envs: { A: '1' } },
      undefined,
      undefined,
    );
    expect(result).toEqual({ exitCode: 2, stdout: 'a\nb\n', stderr: 'oops\n' });
  });

  it('caps output on request and reports the original lengths', async () => {
    const run = vi
      .fn()
      .mockResolvedValue(execution({ stdout: ['abcdef'], stderr: ['xy'] }));
    const session = wrapOpenSandbox(fakeSandbox({ commands: { run } }), {
      ports: [],
    });

    const result = await session.run({ command: 'cat', maxOutputLength: 3 });

    expect(result).toEqual({
      exitCode: 0,
      stdout: 'abc',
      stderr: 'xy',
      stdoutLength: 6,
      stderrLength: 2,
    });
  });

  it('returns null for missing files and slices line ranges', async () => {
    const readFile = vi.fn(async (path: string) => {
      if (path === '/workspace/notes.txt') return 'one\ntwo\nthree';
      throw notFound();
    });
    const session = wrapOpenSandbox(fakeSandbox({ files: { readFile } }), {
      ports: [],
    });

    expect(await session.readTextFile({ path: 'missing.txt' })).toBeNull();
    expect(await session.readTextFile({ path: 'notes.txt' })).toBe(
      'one\ntwo\nthree',
    );
    expect(
      await session.readTextFile({
        path: 'notes.txt',
        startLine: 2,
        endLine: 3,
      }),
    ).toBe('two\nthree');
  });

  it('maps stat results and directory listings', async () => {
    const getFileInfo = vi.fn(async ([path]: string[]) => {
      if (path === '/workspace/app') return fileInfo(path, 'directory', 4096);
      throw notFound();
    });
    const listDirectory = vi.fn(async ({ path }: { path: string }) => {
      if (path !== '/workspace/app') throw notFound();
      return [
        { path: '/workspace/app/src', type: 'directory' as const },
        { path: '/workspace/app/index.html', type: 'file' as const },
        { path: '/workspace/app/src/main.tsx', type: 'file' as const },
      ];
    });
    const session = wrapOpenSandbox(
      fakeSandbox({ files: { getFileInfo, listDirectory } }),
      { ports: [] },
    );

    expect(await session.stat({ path: 'app' })).toEqual({
      type: 'directory',
      size: 4096,
    });
    expect(await session.stat({ path: 'nope' })).toBeNull();
    // Only direct children, as names rather than full paths.
    expect(await session.listDirectory({ path: 'app' })).toEqual([
      { name: 'src', type: 'directory' },
      { name: 'index.html', type: 'file' },
    ]);
    expect(await session.listDirectory({ path: 'nope' })).toBeNull();
  });

  it('deletes files, reports missing ones, and refuses directories', async () => {
    const getFileInfo = vi.fn(async ([path]: string[]) => {
      if (path === '/workspace/a.txt') return fileInfo(path, 'file', 1);
      if (path === '/workspace/dir') return fileInfo(path, 'directory', 0);
      throw notFound();
    });
    const deleteFiles = vi.fn(async () => {});
    const session = wrapOpenSandbox(
      fakeSandbox({ files: { getFileInfo, deleteFiles } }),
      { ports: [] },
    );

    expect(await session.deleteFile({ path: 'a.txt' })).toBe(true);
    expect(deleteFiles).toHaveBeenCalledWith(['/workspace/a.txt']);
    expect(await session.deleteFile({ path: 'missing.txt' })).toBe(false);
    await expect(session.deleteFile({ path: 'dir' })).rejects.toThrow(
      'is a directory',
    );
  });

  it('builds port URLs from the OpenSandbox endpoint', async () => {
    const getEndpoint = vi.fn(async (port: number) =>
      port === 8080
        ? { endpoint: '127.0.0.1:47628' }
        : {
            endpoint: `127.0.0.1:57783/proxy/${port}`,
            headers: { 'x-token': 't' },
          },
    );
    const session = wrapOpenSandbox(fakeSandbox({ getEndpoint }), {
      ports: [4100, 8080],
    });

    expect(
      await session.getPortEndpoint({ port: 4100, protocol: 'ws' }),
    ).toEqual({
      url: 'ws://127.0.0.1:57783/proxy/4100',
      headers: { 'x-token': 't' },
    });
    expect(await session.getPortEndpoint({ port: 8080 })).toEqual({
      url: 'http://127.0.0.1:47628',
    });
  });

  it('goes through the OpenSandbox server with its key, but gives the browser the published port', async () => {
    const getEndpoint = vi.fn(async (port: number) => ({
      endpoint: `opensandbox:8090/sandboxes/sbx-1/proxy/${port}`,
    }));
    const getSandboxEndpoint = vi.fn(async () => ({
      endpoint: '127.0.0.1:47628',
    }));
    const session = wrapOpenSandbox(
      fakeSandbox({ getEndpoint, getSandboxEndpoint, useServerProxy: true }),
      { ports: [4100, 8080] },
    );

    expect(
      await session.getPortEndpoint({ port: 4100, protocol: 'ws' }),
    ).toEqual({
      url: 'ws://opensandbox:8090/sandboxes/sbx-1/proxy/4100',
      headers: { 'OPEN-SANDBOX-API-KEY': 'server-key' },
    });
    expect(await session.getHostPortUrl(8080)).toBe('http://127.0.0.1:47628');
    expect(getSandboxEndpoint).toHaveBeenCalledWith('sbx-1', 8080, false);
  });

  it('streams spawned output and interrupts the command on kill', async () => {
    let finish!: (value: ReturnType<typeof execution>) => void;
    const run = vi.fn(
      (
        _command: string,
        _options: unknown,
        handlers: {
          onInit: (init: { id: string }) => void;
          onStdout: (message: { text: string }) => void;
        },
      ) => {
        handlers.onInit({ id: 'cmd-1' });
        handlers.onStdout({ text: 'ready\n' });
        return new Promise((resolve) => {
          finish = resolve;
        });
      },
    );
    const interrupt = vi.fn(async () => {
      finish(execution({ exitCode: -1 }));
    });
    const session = wrapOpenSandbox(
      fakeSandbox({ commands: { run, interrupt } as never }),
      { ports: [] },
    );

    const process = await session.spawn({ command: 'node bridge.mjs' });
    await process.kill();

    expect(interrupt).toHaveBeenCalledWith('cmd-1');
    expect(await process.wait()).toEqual({ exitCode: -1 });
    expect(await new Response(process.stdout).text()).toBe('ready\n');
  });

  it('gives tools a restricted view without lifecycle or network control', () => {
    const session = wrapOpenSandbox(fakeSandbox({}), { ports: [4100] });

    const restricted = session.restricted();

    expect(restricted).toHaveProperty('run');
    expect(restricted).toHaveProperty('readTextFile');
    expect(restricted).not.toHaveProperty('stop');
    expect(restricted).not.toHaveProperty('destroy');
    expect(restricted).not.toHaveProperty('getPortEndpoint');
    expect(restricted).not.toHaveProperty('native');
  });

  it('offers request transformations only when it has somewhere to send them', async () => {
    const plain = wrapOpenSandbox(fakeSandbox({}), { ports: [4100] });
    expect(plain).not.toHaveProperty('addRequestTransformations');

    const addRequestTransformations = vi.fn().mockResolvedValue(undefined);
    const session = wrapOpenSandbox(fakeSandbox({}), {
      ports: [4100],
      addRequestTransformations,
    });
    const rules = [
      {
        match: { host: 'key-proxy' },
        transform: { headers: { 'x-api-key': 'real-key' } },
      },
    ];
    await session.addRequestTransformations?.(rules);

    expect(addRequestTransformations).toHaveBeenCalledWith(rules);
    // Agent tools can't change the rules.
    expect(session.restricted()).not.toHaveProperty(
      'addRequestTransformations',
    );
  });
});
