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

export const chats = pgTable('chats', {
  id: uuid('id').primaryKey().defaultRandom(),
  title: text('title').notNull(),
  /** The coding agent this chat uses, e.g. `claude-code`. */
  harness: text('harness').notNull(),
  model: text('model').notNull(),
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
