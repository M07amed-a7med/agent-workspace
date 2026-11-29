import { z } from 'zod';

/**
 * Body of POST /api/chats/:id/messages: the newest message only, in the AI SDK
 * UIMessage shape. The agent keeps its own history, so nothing else is sent.
 */
export const sendMessageSchema = z.object({
  message: z.object({
    id: z.string().min(1).max(100),
    role: z.enum(['user', 'assistant']),
    parts: z.array(z.looseObject({ type: z.string() })).min(1),
    metadata: z.unknown().optional(),
  }),
});

export type SendMessage = z.infer<typeof sendMessageSchema>;
