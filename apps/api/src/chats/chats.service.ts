import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { asc, desc, eq } from 'drizzle-orm';
import { defaultModelOf, isModelOf } from '../agents/catalog.js';
import type { Database } from '../database/database.js';
import { chats, messages, type Chat } from '../database/schema.js';
import type { CreateChat, UpdateChat } from './chats.schemas.js';

@Injectable()
export class ChatsService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** All chats, most recently updated first (the sidebar order). */
  list(): Promise<Chat[]> {
    return this.db.select().from(chats).orderBy(desc(chats.updatedAt));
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

  async create(input: CreateChat): Promise<Chat> {
    const [chat] = await this.db
      .insert(chats)
      .values({
        title: input.title ?? 'New chat',
        harness: input.harness,
        model: input.model ?? defaultModelOf(input.harness),
      })
      .returning();
    return chat;
  }

  async update(id: string, input: UpdateChat): Promise<Chat> {
    if (input.model !== undefined) {
      const chat = await this.findOrThrow(id);
      if (!isModelOf(chat.harness, input.model)) {
        throw new BadRequestException(
          `Model ${input.model} is not available for ${chat.harness}.`,
        );
      }
    }
    const [chat] = await this.db
      .update(chats)
      .set({ ...input, updatedAt: new Date() })
      .where(eq(chats.id, id))
      .returning();
    if (!chat) throw new NotFoundException(`Chat ${id} not found.`);
    return chat;
  }

  /** Deletes the chat; its messages go with it (ON DELETE CASCADE). */
  async remove(id: string): Promise<void> {
    const deleted = await this.db
      .delete(chats)
      .where(eq(chats.id, id))
      .returning({ id: chats.id });
    if (deleted.length === 0) {
      throw new NotFoundException(`Chat ${id} not found.`);
    }
  }

  private async findOrThrow(id: string): Promise<Chat> {
    const [chat] = await this.db.select().from(chats).where(eq(chats.id, id));
    if (!chat) throw new NotFoundException(`Chat ${id} not found.`);
    return chat;
  }
}
