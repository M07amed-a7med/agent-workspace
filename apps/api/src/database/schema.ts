import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

// Database tables. After changing them, run `pnpm --filter api db:generate`
// to create a migration; the API applies pending migrations when it starts.

export type SandboxStatus = 'none' | 'starting' | 'ready' | 'error';

export const chats = pgTable('chats', {
  id: uuid('id').primaryKey().defaultRandom(),
  title: text('title').notNull(),
  /** The coding agent this chat uses, e.g. `claude-code`. */
  harness: text('harness').notNull(),
  model: text('model').notNull(),
  /** The chat's OpenSandbox sandbox, once one has been created. */
  sandboxId: text('sandbox_id'),
  sandboxStatus: text('sandbox_status')
    .$type<SandboxStatus>()
    .notNull()
    .default('none'),
  /** Why the sandbox failed, when sandboxStatus is `error`. */
  sandboxError: text('sandbox_error'),
  /**
   * The agent session's resume state (from `session.detach()`), so the next
   * message continues the same conversation. It holds the key that reconnects
   * to the agent's bridge, so it stays on the server and is never returned
   * by the API.
   */
  resumeState: jsonb('resume_state'),
  /**
   * The reply stream of the turn in progress (see StreamsService), so a page
   * that reloads mid-turn can pick it up again. Null when no turn is running.
   */
  activeStreamId: text('active_stream_id'),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/**
 * Messages are stored in the AI SDK's UIMessage shape (role + parts), which
 * is exactly what the chat UI renders, so a reload shows the same thing.
 */
export const messages = pgTable(
  'messages',
  {
    /** The UIMessage id. */
    id: text('id').primaryKey(),
    chatId: uuid('chat_id')
      .notNull()
      .references(() => chats.id, { onDelete: 'cascade' }),
    role: text('role').$type<'system' | 'user' | 'assistant'>().notNull(),
    parts: jsonb('parts').$type<unknown[]>().notNull(),
    metadata: jsonb('metadata'),
    /** Insertion order, so messages always come back in the order sent. */
    seq: integer('seq').generatedAlwaysAsIdentity(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index('messages_chat_id_seq_idx').on(table.chatId, table.seq)],
);

export type Chat = typeof chats.$inferSelect;
export type Message = typeof messages.$inferSelect;
