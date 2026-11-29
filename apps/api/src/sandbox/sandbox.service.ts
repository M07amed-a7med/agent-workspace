import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  ConnectionConfig,
  SandboxApiException,
} from '@alibaba-group/opensandbox';
import { eq } from 'drizzle-orm';
import { getConfig } from '../config.js';
import type { Database } from '../database/database.js';
import { chats, type Chat, type SandboxStatus } from '../database/schema.js';
import {
  createOpenSandboxSession,
  resumeOpenSandboxSession,
  type OpenSandboxSession,
} from './opensandbox-session.js';

/** Claude Code's bridge listens on the first port; 8080 is the app preview. */
export const SANDBOX_PORTS = [4100, 8080];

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
  }).withTransportIfMissing();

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

function isNotFound(error: unknown): boolean {
  return error instanceof SandboxApiException && error.statusCode === 404;
}
