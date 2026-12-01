import {
  readUIMessageStream,
  simulateReadableStream,
  type UIMessage,
  type UIMessageChunk,
} from 'ai';
import { replayChunks, withReplay } from './replay.js';

/** A reply that did some work, asked a question and got its answer. */
const answered: UIMessage = {
  id: 'reply-1',
  role: 'assistant',
  metadata: { harness: 'claude-code', timing: { totalMs: 4_900 } },
  parts: [
    { type: 'step-start' },
    { type: 'reasoning', text: 'They want a theme.', state: 'done' },
    { type: 'text', text: 'Let me look first.', state: 'done' },
    {
      type: 'tool-bash',
      toolCallId: 'call-1',
      state: 'output-available',
      input: { command: 'ls src' },
      output: 'App.tsx',
    },
    {
      type: 'dynamic-tool',
      toolName: 'fileChange',
      toolCallId: 'call-2',
      state: 'output-error',
      input: { path: 'src/App.tsx' },
      errorText: 'Not found.',
    },
    { type: 'step-start' },
    {
      type: 'tool-askUserQuestions',
      toolCallId: 'call-3',
      state: 'output-available',
      input: { questions: [{ id: 'q1', question: 'Which theme?' }] },
      output: { action: 'answered', answers: { q1: { optionIds: ['dark'] } } },
    },
  ],
};

/** What the turn streams after the answer: one more step. */
const continuation: UIMessageChunk[] = [
  { type: 'start', messageId: 'reply-1' },
  { type: 'start-step' },
  { type: 'text-start', id: 't1' },
  { type: 'text-delta', id: 't1', delta: 'Switched to dark.' },
  { type: 'text-end', id: 't1' },
  { type: 'finish-step' },
  { type: 'finish' },
];

/** The message useChat builds from `chunks`, as a resumed page does. */
async function readMessage(chunks: UIMessageChunk[]) {
  let message: UIMessage | undefined;
  for await (const snapshot of readUIMessageStream({
    stream: simulateReadableStream({ chunks }),
  })) {
    message = snapshot;
  }
  return message;
}

/** All of a stream's strings, in order. */
async function readAll(stream: ReadableStream<string>) {
  const reader = stream.getReader();
  const values: string[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return values;
    values.push(value);
  }
}

const sse = (chunk: UIMessageChunk) => `data: ${JSON.stringify(chunk)}\n\n`;

describe('replayChunks', () => {
  it('rebuilds the reply, and what the turn streams next adds to it', async () => {
    const message = await readMessage([
      ...replayChunks(answered),
      ...continuation,
    ]);

    expect(message).toMatchObject({
      id: 'reply-1',
      role: 'assistant',
      metadata: answered.metadata,
      parts: [
        ...answered.parts,
        { type: 'step-start' },
        { type: 'text', text: 'Switched to dark.' },
      ],
    });
  });

  it('keeps a tool call that is still waiting for its result', async () => {
    const waiting: UIMessage = {
      id: 'reply-2',
      role: 'assistant',
      parts: [
        { type: 'step-start' },
        {
          type: 'tool-askUserQuestions',
          toolCallId: 'call-1',
          state: 'input-available',
          input: { questions: [] },
        },
      ],
    };

    expect(await readMessage(replayChunks(waiting))).toMatchObject(waiting);
  });
});

describe('withReplay', () => {
  it('sends the replay first, then the stream unchanged', async () => {
    const events = ['data: {"type":"start-step"}\n\n', 'data: [DONE]\n\n'];
    const stream = simulateReadableStream({ chunks: events });

    const replayed = await readAll(withReplay(answered, stream));

    expect(replayed).toEqual([...replayChunks(answered).map(sse), ...events]);
  });
});
