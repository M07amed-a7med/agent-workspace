import { z } from 'zod';

export const MAX_ATTACHMENTS = 5;
export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024;

/**
 * A file the user attached (useChat's FileUIPart). Only inline data URLs are
 * accepted: the API never fetches a URL a client sends.
 */
const attachmentSchema = z.object({
  type: z.literal('file'),
  mediaType: z.string().min(1).max(200),
  filename: z.string().min(1).max(200).optional(),
  // Base64 takes 4 characters for every 3 bytes, plus the data: header.
  url: z
    .string()
    .startsWith('data:')
    .max(Math.ceil((MAX_ATTACHMENT_BYTES * 4) / 3) + 300),
});

const partSchema = z
  .looseObject({ type: z.string() })
  .refine(
    (part) => part.type !== 'file' || attachmentSchema.safeParse(part).success,
    {
      message: `Attachments must be files of at most ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB.`,
    },
  );

/**
 * Body of POST /api/chats/:id/messages: the newest message only, in the AI SDK
 * UIMessage shape. The agent keeps its own history, so nothing else is sent.
 */
export const sendMessageSchema = z.object({
  message: z.object({
    id: z.string().min(1).max(100),
    role: z.enum(['user', 'assistant']),
    parts: z
      .array(partSchema)
      .min(1)
      .refine(
        (parts) =>
          parts.filter((part) => part.type === 'file').length <=
          MAX_ATTACHMENTS,
        { message: `Attach at most ${MAX_ATTACHMENTS} files.` },
      ),
    metadata: z.unknown().optional(),
  }),
});

export type SendMessage = z.infer<typeof sendMessageSchema>;
