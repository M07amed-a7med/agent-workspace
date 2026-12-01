import { posix } from 'node:path';
import {
  HarnessSandboxAuthenticationError,
  type HarnessV1NetworkSandboxSession,
  type HarnessV1PortEndpoint,
  type HarnessV1RequestTransformation,
} from '@ai-sdk/harness';
import {
  ConnectionConfig,
  Sandbox,
  SandboxApiException,
} from '@alibaba-group/opensandbox';
import type { Experimental_SandboxSession } from 'ai';

/**
 * The AI SDK harness talks to sandboxes through `HarnessV1NetworkSandboxSession`
 * (file I/O, commands, ports, lifecycle). This file implements that interface
 * on top of an OpenSandbox sandbox, the way `@ai-sdk/sandbox-vercel` does for
 * Vercel Sandbox.
 */

const PROVIDER_ID = 'opensandbox';

/** Base directory for commands and relative paths inside the sandbox. */
export const DEFAULT_WORKING_DIRECTORY = '/workspace';

/** The harness session plus the raw OpenSandbox handle for lifecycle calls. */
export type OpenSandboxSession = HarnessV1NetworkSandboxSession & {
  readonly native: Sandbox;
  /**
   * A port's URL as Docker publishes it on this machine, for the browser.
   * Unlike `getPortUrl`, never through the OpenSandbox server.
   */
  getHostPortUrl(port: number): Promise<string>;
};

/** Header that carries the OpenSandbox server's API key. */
const API_KEY_HEADER = 'OPEN-SANDBOX-API-KEY';

type SandboxSession = Experimental_SandboxSession;

interface SessionOptions {
  /** Ports the sandbox exposes. Bridge-backed agents use the first one. */
  ports: readonly number[];
  workingDirectory?: string;
  /**
   * Applies request rules outside the sandbox (see key-proxy.ts). With it,
   * the harness gives the sandbox placeholder credentials and a rule that
   * swaps in the real ones. Without it, the harness forwards the real ones.
   */
  addRequestTransformations?: (
    rules: ReadonlyArray<HarnessV1RequestTransformation>,
  ) => Promise<void>;
}

export interface CreateOpenSandboxSessionOptions extends SessionOptions {
  connectionConfig: ConnectionConfig;
  image: string;
  /**
   * The sandbox's main process. OpenSandbox ignores the image's CMD and runs
   * `tail -f /dev/null` unless this is set.
   */
  entrypoint?: string[];
  env?: Record<string, string>;
  metadata?: Record<string, string>;
  /** Server-side time to live. The sandbox is deleted when it runs out. */
  timeoutSeconds?: number;
  abortSignal?: AbortSignal;
}

export interface ResumeOpenSandboxSessionOptions extends SessionOptions {
  connectionConfig: ConnectionConfig;
  sandboxId: string;
  abortSignal?: AbortSignal;
}

/** Creates a new sandbox and returns it as a harness sandbox session. */
export async function createOpenSandboxSession({
  connectionConfig,
  image,
  ports,
  workingDirectory = DEFAULT_WORKING_DIRECTORY,
  entrypoint,
  env,
  metadata,
  timeoutSeconds = 60 * 60,
  abortSignal,
  addRequestTransformations,
}: CreateOpenSandboxSessionOptions): Promise<OpenSandboxSession> {
  const sandbox = await withAuthErrors(() =>
    Sandbox.create({
      connectionConfig,
      image,
      entrypoint,
      env,
      metadata,
      timeoutSeconds,
      signal: abortSignal,
    }),
  );
  // Commands start in the working directory, so it has to exist.
  await sandbox.commands.run(
    `mkdir -p ${shellQuote(workingDirectory)}`,
    undefined,
    undefined,
    abortSignal,
  );
  return wrapOpenSandbox(sandbox, {
    ports,
    workingDirectory,
    addRequestTransformations,
  });
}

/** Reattaches to an existing sandbox, unpausing it if it was stopped. */
export async function resumeOpenSandboxSession({
  connectionConfig,
  sandboxId,
  ports,
  workingDirectory = DEFAULT_WORKING_DIRECTORY,
  abortSignal,
  addRequestTransformations,
}: ResumeOpenSandboxSessionOptions): Promise<OpenSandboxSession> {
  // A paused sandbox fails health checks, so connect first and check its state.
  let sandbox = await withAuthErrors(() =>
    Sandbox.connect({
      connectionConfig,
      sandboxId,
      skipHealthCheck: true,
      signal: abortSignal,
    }),
  );
  const { status } = await sandbox.getInfo();
  if (status.state === 'Paused') {
    sandbox = await sandbox.resume();
  }
  return wrapOpenSandbox(sandbox, {
    ports,
    workingDirectory,
    addRequestTransformations,
  });
}

/** Wraps an OpenSandbox handle in the harness sandbox session interface. */
export function wrapOpenSandbox(
  sandbox: Sandbox,
  {
    ports,
    workingDirectory = DEFAULT_WORKING_DIRECTORY,
    addRequestTransformations,
  }: SessionOptions,
): OpenSandboxSession {
  // Relative paths and working directories resolve against one base directory.
  const resolvePath = (path = '.') => posix.resolve(workingDirectory, path);

  const run: SandboxSession['run'] = async ({
    command,
    workingDirectory: cwd,
    env,
    abortSignal,
    maxOutputLength,
  }) => {
    const execution = await sandbox.commands.run(
      command,
      { workingDirectory: resolvePath(cwd), envs: env },
      undefined,
      abortSignal,
    );
    const stdout = execution.logs.stdout.map((m) => m.text).join('');
    const stderr = execution.logs.stderr.map((m) => m.text).join('');
    // A non-zero exit is reported, not thrown; `error` carries it too.
    const exitCode = execution.exitCode ?? execution.error?.exitCode ?? 0;
    if (maxOutputLength === undefined) return { exitCode, stdout, stderr };
    // Callers can cap the output; the original lengths say what was cut.
    return {
      exitCode,
      stdout: stdout.slice(0, maxOutputLength),
      stderr: stderr.slice(0, maxOutputLength),
      stdoutLength: stdout.length,
      stderrLength: stderr.length,
    };
  };

  // Long-running process (the agent's bridge, for example). Output is streamed
  // as it arrives; OpenSandbox gives each command an id we can interrupt.
  const spawn = (async ({
    command,
    workingDirectory: cwd,
    env,
    abortSignal,
    stdin,
  }: Parameters<SandboxSession['spawn']>[0]) => {
    if (stdin) {
      throw new Error('OpenSandbox sessions do not support stdin for spawn.');
    }
    abortSignal?.throwIfAborted();

    const stdout = new OutputStream();
    const stderr = new OutputStream();
    let resolveCommandId!: (id: string | undefined) => void;
    const commandId = new Promise<string | undefined>((resolve) => {
      resolveCommandId = resolve;
    });

    const finished = sandbox.commands
      .run(
        command,
        { workingDirectory: resolvePath(cwd), envs: env },
        {
          onInit: ({ id }) => resolveCommandId(id),
          onStdout: ({ text }) => stdout.push(text),
          onStderr: ({ text }) => stderr.push(text),
          skipAccumulation: true,
        },
      )
      .then(
        (execution) => {
          stdout.close();
          stderr.close();
          return {
            exitCode: execution.exitCode ?? execution.error?.exitCode ?? 0,
          };
        },
        (error: unknown) => {
          stdout.fail(error);
          stderr.fail(error);
          throw error;
        },
      )
      .finally(() => resolveCommandId(undefined));
    // Nobody may call wait(); don't let a failure crash the process.
    finished.catch(() => {});

    let killed = false;
    const kill = async () => {
      if (killed) return;
      killed = true;
      const id = await commandId;
      if (id) await sandbox.commands.interrupt(id).catch(() => {});
    };

    // The interface says: aborting kills the process and wait() rejects.
    const aborted = new Promise<never>((_, reject) => {
      abortSignal?.addEventListener(
        'abort',
        () => {
          void kill();
          reject(abortSignal.reason);
        },
        { once: true },
      );
    });
    aborted.catch(() => {});

    // Return once the command has started, so a bad command fails here.
    await Promise.race([commandId, finished]);

    return {
      stdout: stdout.readable,
      stderr: stderr.readable,
      wait: () => (abortSignal ? Promise.race([finished, aborted]) : finished),
      kill,
    };
    // The interface overloads spawn for processes with stdin. We reject those
    // above, so this never returns the stdin variant.
  }) as unknown as SandboxSession['spawn'];

  const readBinaryFile: SandboxSession['readBinaryFile'] = async ({
    path,
    abortSignal,
  }) => {
    abortSignal?.throwIfAborted();
    return nullIfMissing(() => sandbox.files.readBytes(resolvePath(path)));
  };

  const readFile: SandboxSession['readFile'] = async (options) => {
    const bytes = await readBinaryFile(options);
    if (bytes === null) return null;
    // Files the agent works with are small, so one chunk is fine.
    return new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
  };

  const readTextFile: SandboxSession['readTextFile'] = async ({
    path,
    encoding,
    startLine,
    endLine,
    abortSignal,
  }) => {
    abortSignal?.throwIfAborted();
    const text = await nullIfMissing(() =>
      sandbox.files.readFile(
        resolvePath(path),
        encoding ? { encoding } : undefined,
      ),
    );
    if (text === null || (startLine === undefined && endLine === undefined)) {
      return text;
    }
    // Line numbers are 1-based and inclusive.
    return text
      .split('\n')
      .slice((startLine ?? 1) - 1, endLine)
      .join('\n');
  };

  const write = async (
    path: string,
    data: string | Uint8Array | ReadableStream<Uint8Array>,
    abortSignal?: AbortSignal,
  ) => {
    abortSignal?.throwIfAborted();
    // OpenSandbox creates missing parent directories itself.
    await sandbox.files.writeFiles([{ path: resolvePath(path), data }]);
  };

  const stat: SandboxSession['stat'] = async ({ path, abortSignal }) => {
    abortSignal?.throwIfAborted();
    const resolved = resolvePath(path);
    const info = await nullIfMissing(() =>
      sandbox.files.getFileInfo([resolved]),
    );
    const entry = info?.[resolved];
    if (!entry) return null;
    const type =
      entry.type === 'file' || entry.type === 'directory'
        ? entry.type
        : 'other';
    return { type, size: entry.size ?? 0 };
  };

  const listDirectory: SandboxSession['listDirectory'] = async ({
    path,
    abortSignal,
  }) => {
    abortSignal?.throwIfAborted();
    const resolved = resolvePath(path);
    const entries = await nullIfMissing(() =>
      sandbox.files.listDirectory({ path: resolved, depth: 1 }),
    );
    if (entries === null) return null;
    return entries
      .filter((entry) => posix.dirname(entry.path) === resolved)
      .map((entry) => ({
        name: posix.basename(entry.path),
        type: entry.type ?? 'other',
      }));
  };

  const deleteFile: SandboxSession['deleteFile'] = async (options) => {
    // OpenSandbox ignores missing files, so check first to report `false`.
    const info = await stat(options);
    if (info === null) return false;
    if (info.type === 'directory') {
      throw new Error(`Cannot delete ${options.path}: it is a directory.`);
    }
    await sandbox.files.deleteFiles([resolvePath(options.path)]);
    return true;
  };

  const getPortEndpoint = async ({
    port,
    protocol = 'http',
  }: {
    port: number;
    protocol?: 'http' | 'https' | 'ws';
  }): Promise<HarnessV1PortEndpoint> => {
    // Port 8080 gets its own host port; any other port is reached through the
    // sandbox's execd proxy, so the endpoint can include a /proxy/<port> path.
    // With useServerProxy, all of them go through the OpenSandbox server.
    const endpoint = await sandbox.getEndpoint(port);
    const headers = { ...endpoint.headers };
    // The server wants its API key on proxied requests, as the SDK's own
    // requests send it. It doesn't pass the key on to the sandbox.
    const { apiKey, useServerProxy } = sandbox.connectionConfig;
    if (useServerProxy && apiKey) headers[API_KEY_HEADER] = apiKey;
    const url = `${protocol}://${endpoint.endpoint}`;
    return Object.keys(headers).length > 0 ? { url, headers } : { url };
  };

  const getHostPortUrl = async (port: number) => {
    const { endpoint } = await sandbox.sandboxes.getSandboxEndpoint(
      sandbox.id,
      port,
      false,
    );
    return `http://${endpoint}`;
  };

  const fileAndProcessOperations: SandboxSession = {
    description:
      `OpenSandbox sandbox ${sandbox.id}. Working directory: ` +
      `${workingDirectory}. Exposed ports: ${ports.join(', ')}.`,
    run,
    spawn,
    readFile,
    readBinaryFile,
    readTextFile,
    writeFile: ({ path, content, abortSignal }) =>
      write(path, content, abortSignal),
    writeBinaryFile: ({ path, content, abortSignal }) =>
      write(path, content, abortSignal),
    writeTextFile: ({ path, content, encoding, abortSignal }) =>
      write(
        path,
        encoding && !/^utf-?8$/i.test(encoding)
          ? Buffer.from(content, encoding as BufferEncoding)
          : content,
        abortSignal,
      ),
    stat,
    listDirectory,
    deleteFile,
  };

  return {
    ...fileAndProcessOperations,
    id: sandbox.id,
    native: sandbox,
    defaultWorkingDirectory: workingDirectory,
    ports,
    getPortEndpoint,
    getPortUrl: async (options) => (await getPortEndpoint(options)).url,
    getHostPortUrl,
    // The harness checks for this to decide between a placeholder key and
    // the real one, so it is only there when the rules have somewhere to go.
    ...(addRequestTransformations && { addRequestTransformations }),
    // Stopping pauses the container, so it can be resumed with its files.
    stop: async () => {
      const { status } = await sandbox.getInfo();
      if (status.state === 'Running') await sandbox.pause();
    },
    destroy: async () => {
      try {
        await sandbox.kill();
      } catch (error) {
        if (!isNotFound(error)) throw error;
      } finally {
        await sandbox.close();
      }
    },
    // The view handed to agent tools: files and processes, no lifecycle.
    restricted: () => ({ ...fileAndProcessOperations }),
  };
}

/** A byte stream that a callback-based producer can push text into. */
class OutputStream {
  private readonly encoder = new TextEncoder();
  private controller!: ReadableStreamDefaultController<Uint8Array>;
  private done = false;
  readonly readable = new ReadableStream<Uint8Array>({
    start: (controller) => {
      this.controller = controller;
    },
  });

  push(text: string) {
    if (!this.done) this.controller.enqueue(this.encoder.encode(text));
  }

  close() {
    if (this.done) return;
    this.done = true;
    this.controller.close();
  }

  fail(error: unknown) {
    if (this.done) return;
    this.done = true;
    this.controller.error(error);
  }
}

function isNotFound(error: unknown): boolean {
  return error instanceof SandboxApiException && error.statusCode === 404;
}

/** The interface returns `null` for missing paths; OpenSandbox answers 404. */
async function nullIfMissing<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

/** Lets the harness tell configuration problems apart from outages. */
async function withAuthErrors<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (
      error instanceof SandboxApiException &&
      (error.statusCode === 401 || error.statusCode === 403)
    ) {
      throw new HarnessSandboxAuthenticationError({
        message:
          'OpenSandbox rejected the request: check OPEN_SANDBOX_API_KEY.',
        sandboxProviderId: PROVIDER_ID,
        cause: error,
      });
    }
    throw error;
  }
}

/** Quotes a value as one shell word: 'it'\''s' for it's. */
export function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}
