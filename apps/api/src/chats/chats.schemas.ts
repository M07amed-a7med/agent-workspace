import { z } from 'zod';
import { DEFAULT_HARNESS, HARNESS_IDS, isModelOf } from '../agents/catalog.js';

// Request validation. The validation pipe passes the parsed output (with
// defaults applied) to the controller, and answers 400 on invalid input.

export const chatIdSchema = z.uuid();

const titleSchema = z.string().trim().min(1).max(120);

export const createChatSchema = z
  .object({
    title: titleSchema.optional(),
    harness: z.enum(HARNESS_IDS).default(DEFAULT_HARNESS),
    model: z.string().optional(),
  })
  .refine((chat) => !chat.model || isModelOf(chat.harness, chat.model), {
    message: 'This model is not available for the chosen agent.',
    path: ['model'],
  });

export const updateChatSchema = z
  .object({
    title: titleSchema.optional(),
    /** Only before the chat's first message (see ChatsService.update). */
    harness: z.enum(HARNESS_IDS).optional(),
    model: z.string().min(1).optional(),
  })
  .refine(
    (update) =>
      update.title !== undefined ||
      update.harness !== undefined ||
      update.model !== undefined,
    { message: 'Send a title, an agent or a model to change.' },
  );

export type CreateChat = z.infer<typeof createChatSchema>;
export type UpdateChat = z.infer<typeof updateChatSchema>;
