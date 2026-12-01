import {
  getToolName,
  isDataUIPart,
  isToolUIPart,
  type DynamicToolUIPart,
  type ToolUIPart,
  type UIMessage,
  type UIMessageChunk,
} from 'ai';

/**
 * The stream chunks that rebuild `message`, part by part.
 *
 * A page that reloads mid-turn resumes the reply's stream, and useChat builds
 * the reply from that stream alone: it expects the reply from its start. A
 * reply that continues after the user answered its question streams only
 * what comes after the answer, so the copy kept for resuming starts with
 * these chunks: the reply as it was when the answer came.
 */
export function replayChunks(message: UIMessage): UIMessageChunk[] {
  const chunks: UIMessageChunk[] = [
    {
      type: 'start',
      messageId: message.id,
      ...(message.metadata !== undefined && {
        messageMetadata: message.metadata,
      }),
    },
  ];
  let inStep = false;
  message.parts.forEach((part, index) => {
    const id = `replay-${index}`;
    if (part.type === 'step-start') {
      if (inStep) chunks.push({ type: 'finish-step' });
      chunks.push({ type: 'start-step' });
      inStep = true;
    } else if (part.type === 'text') {
      chunks.push(
        { type: 'text-start', id },
        { type: 'text-delta', id, delta: part.text },
        { type: 'text-end', id },
      );
    } else if (part.type === 'reasoning') {
      chunks.push(
        { type: 'reasoning-start', id },
        { type: 'reasoning-delta', id, delta: part.text },
        { type: 'reasoning-end', id },
      );
    } else if (isToolUIPart(part)) {
      chunks.push(...toolChunks(part));
    } else if (part.type === 'file') {
      chunks.push({ type: 'file', url: part.url, mediaType: part.mediaType });
    } else if (isDataUIPart(part)) {
      chunks.push({ type: part.type, id: part.id, data: part.data });
    }
    // Sources, custom and steering parts don't occur in this app's replies.
  });
  if (inStep) chunks.push({ type: 'finish-step' });
  return chunks;
}

/** A tool call as chunks: its input, then its result if it has one. */
function toolChunks(part: ToolUIPart | DynamicToolUIPart): UIMessageChunk[] {
  const call = {
    toolCallId: part.toolCallId,
    ...(part.type === 'dynamic-tool' && { dynamic: true }),
    ...(part.providerExecuted !== undefined && {
      providerExecuted: part.providerExecuted,
    }),
  };
  const named = {
    ...call,
    toolName: getToolName(part),
    ...(part.title !== undefined && { title: part.title }),
  };
  if (part.state === 'input-streaming') {
    return [{ type: 'tool-input-start', ...named }];
  }
  const chunks: UIMessageChunk[] = [
    { type: 'tool-input-available', ...named, input: part.input },
  ];
  if (part.state === 'output-available') {
    chunks.push({
      type: 'tool-output-available',
      ...call,
      output: part.output,
    });
  } else if (part.state === 'output-error') {
    chunks.push({
      type: 'tool-output-error',
      ...call,
      errorText: part.errorText,
    });
  }
  return chunks;
}

/**
 * `stream`, a reply's Server-Sent Events, with `message` replayed ahead of
 * it in the same format.
 */
export function withReplay(
  message: UIMessage,
  stream: ReadableStream<string>,
): ReadableStream<string> {
  const replay = replayChunks(message).map(
    (chunk) => `data: ${JSON.stringify(chunk)}\n\n`,
  );
  const reader = stream.getReader();
  return new ReadableStream<string>({
    start(controller) {
      for (const event of replay) controller.enqueue(event);
    },
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel: (reason) => reader.cancel(reason),
  });
}
