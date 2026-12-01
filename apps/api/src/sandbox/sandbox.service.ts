import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { HarnessV1PortEndpoint } from '@ai-sdk/harness';
import {
  ConnectionConfig,
  SandboxApiException,
} from '@alibaba-group/opensandbox';
import { eq } from 'drizzle-orm';
import { getConfig } from '../config.js';
import type { Database } from '../database/database.js';
import { chats, type Chat, type SandboxStatus } from '../database/schema.js';
import { sendToKeyProxy } from './key-proxy.js';
import {
  createOpenSandboxSession,
  resumeOpenSandboxSession,
  type OpenSandboxSession,
} from './opensandbox-session.js';

/**
 * The project folder in every sandbox: the starter app, where the agents work
 * (their workDir "app" under the sandbox's /workspace).
 */
export const PROJECT_ROOT = '/workspace/app';

/** The app's Vite dev server, which the preview shows. */
export const PREVIEW_PORT = 8080;

/** Claude Code's bridge listens on the first port. */
export const SANDBOX_PORTS = [4100, PREVIEW_PORT];

/** How long a sandbox lives without a new message. Each turn renews it. */
const SANDBOX_TTL_SECONDS = 6 * 60 * 60;

/**
 * One OpenSandbox sandbox per chat. Creates it on the chat's first message,
 * reconnects to it afterwards, and records its status on the chat row.
 */
@Injectable()
export class SandboxService implements OnApplicationShutdown {
  private readonly logger = new Logger(SandboxService.name);
  /**
   * One HTTP connection pool for every sandbox. The agent's bridge keeps a
   * request open for as long as it runs (its output stream), so a pool per
   * sandbox could never be closed cleanly after a turn.
   */
  private readonly connectionConfig = new ConnectionConfig({
    domain: getConfig().OPEN_SANDBOX_DOMAIN,
    apiKey: getConfig().OPEN_SANDBOX_API_KEY,
    // Deprecated in OpenSandbox in favour of its ingress gateway, which the
    // Docker runtime doesn't have. See OPEN_SANDBOX_USE_SERVER_PROXY.
    useServerProxy: getConfig().OPEN_SANDBOX_USE_SERVER_PROXY,
  }).withTransportIfMissing();

  /**
   * Keeps the API key out of Claude Code's sandboxes: its requests get the
   * key in the key proxy instead. Given to the sessions agents run in.
   */
  private readonly addRequestTransformations = sendToKeyProxy({
    url: getConfig().KEY_PROXY_URL,
    token: getConfig().OPEN_SANDBOX_API_KEY,
  });

  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** Closes the pool on shutdown, without waiting for bridges that never end. */
  async onApplicationShutdown(): Promise<void> {
    await Promise.race([
      this.connectionConfig.closeTransport(),
      new Promise((resolve) => setTimeout(resolve, 1_000)),
    ]);
  }

  /**
   * Returns the chat's sandbox, ready to use. `created` is true when this is
   * a new sandbox, so the agent must start a new session in it. `onStatus`
   * hears each status change, to pass on to the browser.
   */
  async acquire(
    chat: Chat,
    onStatus: (status: 'starting' | 'ready') => void = () => {},
  ): Promise<{ sandbox: OpenSandboxSession; created: boolean }> {
    if (chat.sandboxId) {
      try {
        const sandbox = await resumeOpenSandboxSession({
          connectionConfig: this.connectionConfig,
          sandboxId: chat.sandboxId,
          ports: SANDBOX_PORTS,
          addRequestTransformations: this.addRequestTransformations,
        });
        await sandbox.native.renew(SANDBOX_TTL_SECONDS);
        await this.setStatus(chat.id, 'ready');
        onStatus('ready');
        return { sandbox, created: false };
      } catch (error) {
        if (!isNotFound(error)) return this.fail(chat.id, error);
        // The sandbox expired or was removed: start a fresh one below.
        this.logger.warn(
          `Sandbox ${chat.sandboxId} of chat ${chat.id} is gone`,
        );
      }
    }

    await this.setStatus(chat.id, 'starting');
    onStatus('starting');
    try {
      const sandbox = await createOpenSandboxSession({
        connectionConfig: this.connectionConfig,
        image: getConfig().SANDBOX_IMAGE,
        entrypoint: ['sandbox-dev-server'],
        ports: SANDBOX_PORTS,
        metadata: { chatId: chat.id },
        timeoutSeconds: SANDBOX_TTL_SECONDS,
        addRequestTransformations: this.addRequestTransformations,
      });
      await this.db
        .update(chats)
        .set({
          sandboxId: sandbox.id,
          sandboxStatus: 'ready',
          sandboxError: null,
        })
        .where(eq(chats.id, chat.id));
      onStatus('ready');
      return { sandbox, created: true };
    } catch (error) {
      return this.fail(chat.id, error);
    }
  }

  /**
   * The chat's sandbox if it still exists, without creating one: for reading
   * its files. Null when the chat has none, or when it has gone (then the
   * chat's status says so, and its next message starts a new one).
   */
  async connect(
    chat: Pick<Chat, 'id' | 'sandboxId'>,
  ): Promise<OpenSandboxSession | null> {
    if (!chat.sandboxId) return null;
    try {
      return await resumeOpenSandboxSession({
        connectionConfig: this.connectionConfig,
        sandboxId: chat.sandboxId,
        ports: SANDBOX_PORTS,
      });
    } catch (error) {
      if (!isNotFound(error)) throw error;
      await this.setStatus(chat.id, 'none');
      return null;
    }
  }

  /**
   * The chat's running sandbox, for its files and preview. 404 for an
   * unknown chat, 409 when it has no running sandbox.
   */
  async running(chatId: string): Promise<OpenSandboxSession> {
    const [chat] = await this.db
      .select({ id: chats.id, sandboxId: chats.sandboxId })
      .from(chats)
      .where(eq(chats.id, chatId));
    if (!chat) throw new NotFoundException(`Chat ${chatId} not found.`);
    const sandbox = await this.connect(chat);
    if (!sandbox) {
      throw new ConflictException(
        'This chat has no running sandbox. Send a message to start one.',
      );
    }
    return sandbox;
  }

  /**
   * Where the browser can load the chat's app: OpenSandbox maps the sandbox's
   * port 8080 to a port on 127.0.0.1. `up` says whether the dev server
   * answers yet; it needs a moment after the sandbox starts.
   */
  async preview(chatId: string): Promise<{ url: string; up: boolean }> {
    const sandbox = await this.running(chatId);
    const [url, endpoint] = await Promise.all([
      sandbox.getHostPortUrl(PREVIEW_PORT),
      // How this API reaches the same port, which differs in a container.
      sandbox.getPortEndpoint({ port: PREVIEW_PORT }),
    ]);
    return { url, up: await answers(endpoint) };
  }

  /** Deletes a sandbox. Missing sandboxes are fine. */
  async destroy(sandboxId: string): Promise<void> {
    try {
      const sandbox = await resumeOpenSandboxSession({
        connectionConfig: this.connectionConfig,
        sandboxId,
        ports: SANDBOX_PORTS,
      });
      await sandbox.destroy();
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }
  }

  private async setStatus(chatId: string, sandboxStatus: SandboxStatus) {
    await this.db
      .update(chats)
      .set({ sandboxStatus, sandboxError: null })
      .where(eq(chats.id, chatId));
  }

  private async fail(chatId: string, error: unknown): Promise<never> {
    const message = error instanceof Error ? error.message : String(error);
    this.logger.error(`Sandbox for chat ${chatId} failed: ${message}`);
    await this.db
      .update(chats)
      .set({ sandboxStatus: 'error', sandboxError: message })
      .where(eq(chats.id, chatId));
    throw error;
  }
}

/** Whether a web server answers at the endpoint, within two seconds. */
async function answers({
  url,
  headers,
}: HarnessV1PortEndpoint): Promise<boolean> {
  try {
    const response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(2_000),
    });
    await response.body?.cancel();
    return response.status < 500;
  } catch {
    return false;
  }
}

function isNotFound(error: unknown): boolean {
  return error instanceof SandboxApiException && error.statusCode === 404;
}
