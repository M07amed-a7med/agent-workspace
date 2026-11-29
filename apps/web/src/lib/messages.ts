import type { UIMessage } from 'ai';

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

/** The plain text of a message: its text parts, joined. */
export function getMessageText(message: UIMessage): string {
  return message.parts
    .map((part) => (part.type === 'text' ? part.text : ''))
    .join('');
}

/**
 * Whether a message part is the agent asking the user questions (the
 * harness's askUserQuestions tool, rendered by QuestionCard).
 */
export function isQuestion(part: UIMessage['parts'][number]): boolean {
  return (
    part.type === 'tool-askUserQuestions' ||
    (part.type === 'dynamic-tool' && part.toolName === 'askUserQuestions')
  );
}
