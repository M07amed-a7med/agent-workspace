import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { asc, desc, eq } from 'drizzle-orm';
import {
  defaultModelOf,
  isModelOf,
  type HarnessId,
} from '../agents/catalog.js';
import type { Database } from '../database/database.js';
import { chats, messages } from '../database/schema.js';
import { SandboxService } from '../sandbox/sandbox.service.js';
import type { CreateChat, UpdateChat } from './chats.schemas.js';

/**
 * The chat fields the API returns. The agent's resume state is left out on
 * purpose: it can reconnect to the agent, so it never leaves the server.
 */
const publicColumns = {
  id: chats.id,
  title: chats.title,
  harness: chats.harness,
  model: chats.model,
  sandboxStatus: chats.sandboxStatus,
  sandboxError: chats.sandboxError,
  createdAt: chats.createdAt,
  updatedAt: chats.updatedAt,
};

@Injectable()
export class ChatsService {
  private readonly logger = new Logger(ChatsService.name);

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly sandboxes: SandboxService,
  ) {}

  /** All chats, most recently updated first (the sidebar order). */
  list() {
    return this.db
      .select(publicColumns)
      .from(chats)
      .orderBy(desc(chats.updatedAt));
  }

  /** One chat with its messages in the AI SDK's UIMessage shape. */
  async get(id: string) {
    const chat = await this.findOrThrow(id);
    const rows = await this.db
      .select()
      .from(messages)
      .where(eq(messages.chatId, id))
      .orderBy(asc(messages.seq));
    return {
      ...chat,
      messages: rows.map(({ id, role, parts, metadata }) => ({
        id,
        role,
        parts,
        ...(metadata ? { metadata } : {}),
      })),
    };
  }

  async create(input: CreateChat) {
    const [chat] = await this.db
      .insert(chats)
      .values({
        title: input.title ?? 'New chat',
        harness: input.harness,
        model: input.model ?? defaultModelOf(input.harness),
      })
      .returning(publicColumns);
    return chat;
  }

  /**
   * Renames a chat or changes its agent or model. The model can change at
   * any time: it is a setting of each turn. The agent can only change before
   * the first message, as the agent's session can't move to another agent.
   */
  async update(id: string, input: UpdateChat) {
    const changes: Partial<typeof chats.$inferInsert> = {
      title: input.title,
      updatedAt: new Date(),
    };
    if (input.harness !== undefined || input.model !== undefined) {
      const current = await this.findOrThrow(id);
      const harness = input.harness ?? (current.harness as HarnessId);
      if (harness !== current.harness && (await this.hasMessages(id))) {
        throw new ConflictException(
          'The agent can only change before the first message.',
        );
      }
      // A newly picked agent starts with its default model.
      const model =
        input.model ??
        (harness === current.harness ? current.model : defaultModelOf(harness));
      if (!isModelOf(harness, model)) {
        throw new BadRequestException(
          `Model ${model} is not available for ${harness}.`,
        );
      }
      Object.assign(changes, { harness, model });
    }
    const [chat] = await this.db
      .update(chats)
      .set(changes)
      .where(eq(chats.id, id))
      .returning(publicColumns);
    if (!chat) throw new NotFoundException(`Chat ${id} not found.`);
    return chat;
  }

  /**
   * Deletes the chat and its sandbox. Messages go with the chat
   * (ON DELETE CASCADE).
   */
  async remove(id: string): Promise<void> {
    const [deleted] = await this.db
      .delete(chats)
      .where(eq(chats.id, id))
      .returning({ sandboxId: chats.sandboxId });
    if (!deleted) throw new NotFoundException(`Chat ${id} not found.`);
    if (deleted.sandboxId) {
      // The chat is already gone; a sandbox that fails to delete expires on its own.
      await this.sandboxes
        .destroy(deleted.sandboxId)
        .catch((error: unknown) =>
          this.logger.warn(
            `Could not delete sandbox ${deleted.sandboxId}: ${String(error)}`,
          ),
        );
    }
  }

  private async findOrThrow(id: string) {
    const [chat] = await this.db
      .select(publicColumns)
      .from(chats)
      .where(eq(chats.id, id));
    if (!chat) throw new NotFoundException(`Chat ${id} not found.`);
    return chat;
  }

  private async hasMessages(chatId: string): Promise<boolean> {
    const [message] = await this.db
      .select({ id: messages.id })
      .from(messages)
      .where(eq(messages.chatId, chatId))
      .limit(1);
    return message !== undefined;
  }
}
