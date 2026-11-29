import type { UIMessage } from 'ai';

/** The plain text of a message: its text parts, joined. */
/**
 * useChat turns a failed request into an Error whose message is the response
 * body. For the API's JSON errors, show just their message.
 */
export function getErrorMessage(error: Error): string {
  try {
    const body = JSON.parse(error.message) as { message?: unknown };
    if (typeof body.message === 'string') return body.message;
  } catch {
    // Not JSON: a network error or an error from the stream.
  }
  return error.message;
}

export function getMessageText(message: UIMessage): string {
  return message.parts
    .map((part) => (part.type === 'text' ? part.text : ''))
    .join('');
}
