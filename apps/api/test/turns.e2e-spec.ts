import type { INestApplication } from '@nestjs/common';
import {
  jsonSchema,
  readUIMessageStream,
  simulateReadableStream,
  streamText,
  tool,
  type ModelMessage,
  type ToolSet,
  type UIMessage,
  type UIMessageChunk,
} from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { eq } from 'drizzle-orm';
import { setTimeout } from 'node:timers/promises';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AgentsService } from '../src/agents/agents.service.js';
import { chats } from '../src/database/schema.js';
import { SandboxService } from '../src/sandbox/sandbox.service.js';
import { createTestApp, getDatabase, resetDatabase } from './test-app.js';

// The real API, database and AI SDK streaming, with Claude Code and the
// sandbox replaced by fakes: a scripted model answers instead of the agent.

/** A scripted reply that writes `deltas` as text, `delayMs` apart. */
function replyStream(deltas: string[], delayMs = 0) {
  return streamText({
    model: new MockLanguageModelV4({
      doStream: async () => ({
        stream: simulateReadableStream({
          chunkDelayInMs: delayMs,
          chunks: [
            { type: 'stream-start', warnings: [] },
            { type: 'text-start', id: 't1' },
            ...deltas.map((delta) => ({
              type: 'text-delta' as const,
              id: 't1',
              delta,
            })),
            { type: 'text-end', id: 't1' },
            {
              type: 'finish',
              finishReason: { unified: 'stop', raw: undefined },
              usage: {
                inputTokens: {
                  total: 10,
                  noCache: 10,
                  cacheRead: 0,
                  cacheWrite: 0,
                },
                outputTokens: { total: 5, text: 5, reasoning: 0 },
              },
            },
          ],
        }),
      }),
    }),
    prompt: 'ignored',
  });
}

/**
 * A reply that writes `text`, calls `wrote`, then never ends on its own: only
 * stopping the turn (its abort signal) ends it.
 */
function endlessReply(
  text: string,
  wrote: () => void,
  abortSignal?: AbortSignal,
) {
  return streamText({
    model: new MockLanguageModelV4({
      doStream: async () => ({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            controller.enqueue({ type: 'text-start', id: 't1' });
            controller.enqueue({ type: 'text-delta', id: 't1', delta: text });
            wrote();
          },
        }),
      }),
    }),
    prompt: 'ignored',
    abortSignal,
  });
}

/** What the harness's askUserQuestions tool gets from Claude Code. */
const QUESTIONS = {
  allowPartialAnswers: true,
  questions: [
    {
      id: 'question-1',
      question: 'Which framework?',
      options: [
        { id: 'option-1', label: 'React' },
        { id: 'option-2', label: 'Vue' },
      ],
    },
  ],
};

/** A reply that writes `text`, then fails, as when the model's API errors. */
function failingReply(text: string) {
  return streamText({
    model: new MockLanguageModelV4({
      doStream: async () => ({
        stream: simulateReadableStream({
          chunks: [
            { type: 'stream-start', warnings: [] },
            { type: 'text-start', id: 't1' },
            { type: 'text-delta', id: 't1', delta: text },
            { type: 'error', error: new Error('Overloaded') },
          ],
        }),
      }),
    }),
    prompt: 'ignored',
    onError: () => {}, // expected here: don't log it
  });
}

/**
 * A reply that asks the user a question, its chunks `delayMs` apart. The
 * tool has no execute, as with the harness, so the turn ends waiting for the
 * answer.
 */
function questionReply(delayMs = 0) {
  return streamText({
    model: new MockLanguageModelV4({
      doStream: async () => ({
        stream: simulateReadableStream({
          chunkDelayInMs: delayMs,
          chunks: [
            { type: 'stream-start', warnings: [] },
            {
              type: 'tool-call',
              toolCallId: 'q1',
              toolName: 'askUserQuestions',
              input: JSON.stringify(QUESTIONS),
            },
            {
              type: 'finish',
              finishReason: { unified: 'tool-calls', raw: undefined },
              usage: {
                inputTokens: {
                  total: 10,
                  noCache: 10,
                  cacheRead: 0,
                  cacheWrite: 0,
                },
                outputTokens: { total: 5, text: 5, reasoning: 0 },
              },
            },
          ],
        }),
      }),
    }),
    tools: questionTools,
    prompt: 'ignored',
  });
}

const questionTools: ToolSet = {
  askUserQuestions: tool({ inputSchema: jsonSchema({ type: 'object' }) }),
};

/** A HarnessAgent stand-in whose reply is always `reply`. */
function fakeAgent(reply: string) {
  return {
    createSession: vi.fn(async () => ({
      detach: async () => ({ fake: 'resume-state' }),
    })),
    stream: vi.fn(
      async (_options: {
        abortSignal?: AbortSignal;
        messages?: ModelMessage[];
      }) => replyStream([reply]),
    ),
  };
}

/** The chat's sandbox; attachments are written into it. */
const fakeSandbox = {
  writeBinaryFile: vi.fn(
    async (_options: { path: string; content: Uint8Array }) => {},
  ),
};

/** A running sandbox for every chat: it reports "ready" like the real one. */
const fakeSandboxes = {
  acquire: vi.fn(
    async (_chat: unknown, onStatus?: (status: 'ready') => void) => {
      onStatus?.('ready');
      return { sandbox: fakeSandbox, created: false };
    },
  ),
  destroy: vi.fn(),
};

/** A file as useChat attaches it: a FileUIPart with a data URL. */
const attachment = (filename: string, mediaType: string, bytes: Buffer) => ({
  type: 'file',
  filename,
  mediaType,
  url: `data:${mediaType};base64,${bytes.toString('base64')}`,
});

/** Reads a whole Server-Sent Events response as text. */
const readText = (
  res: request.Response,
  done: (error: Error | null, body: string) => void,
) => {
  let body = '';
  res.on('data', (chunk: Buffer) => (body += chunk.toString()));
  res.on('end', () => done(null, body));
};

/** The reply useChat builds from a Server-Sent Events body. */
async function readReply(body: string) {
  const chunks = body
    .split('\n\n')
    .map((event) => event.replace(/^data: /, ''))
    .filter((data) => data.startsWith('{'))
    .map((data) => JSON.parse(data) as UIMessageChunk);
  let reply: UIMessage | undefined;
  for await (const snapshot of readUIMessageStream({
    stream: simulateReadableStream({ chunks }),
  })) {
    reply = snapshot;
  }
  return reply;
}

const userMessage = (id: string, text: string) => ({
  message: { id, role: 'user', parts: [{ type: 'text', text }] },
});

/**
 * The reply sent back with the answer in its question's tool part, as
 * useChat's addToolOutput does.
 */
const withAnswer = <Reply extends { parts: { type: string }[] }>(
  reply: Reply,
) => ({
  ...reply,
  parts: reply.parts.map((part) =>
    part.type === 'tool-askUserQuestions'
      ? {
          ...part,
          state: 'output-available',
          output: {
            action: 'answered',
            answers: { 'question-1': { optionIds: ['option-1'] } },
          },
        }
      : part,
  ),
});

/** What a reply's metadata says about its time (see timing.ts). */
type Timing = { firstTokenMs?: number; totalMs: number };

/** The real app, with the agent and the sandboxes replaced by fakes. */
const createAppWith = (agent: ReturnType<typeof fakeAgent>) =>
  createTestApp((builder) =>
    builder
      .overrideProvider(AgentsService)
      .useValue({ get: () => agent })
      .overrideProvider(SandboxService)
      .useValue(fakeSandboxes),
  );

describe('POST /api/chats/:id/messages (e2e)', () => {
  let app: INestApplication<App>;
  const agent = fakeAgent('Here is your todo app.');
  const api = () => request(app.getHttpServer());

  const getChat = async (id: string) =>
    (await api().get(`/api/chats/${id}`).expect(200)).body as {
      title: string;
      messages: {
        id: string;
        role: string;
        parts: { type: string; text?: string }[];
        metadata?: unknown;
      }[];
    };

  beforeAll(async () => {
    app = await createAppWith(agent);
  });

  beforeEach(async () => {
    await resetDatabase(app);
    vi.clearAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  it('streams the reply and saves both messages', async () => {
    const { body: chat } = await api().post('/api/chats').send({}).expect(201);

    const response = await api()
      .post(`/api/chats/${chat.id}/messages`)
      .send(userMessage('u1', 'Build a todo app'))
      .buffer(true)
      .parse(readText)
      .expect(200)
      .expect('content-type', /text\/event-stream/);

    expect(response.body).toContain('Here is your todo app.');
    expect(response.body).toContain('data-sandbox');
    // Saving happens when the stream ends, just after the response closes.
    await vi.waitFor(async () => {
      const saved = await getChat(chat.id);
      expect(saved.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
      expect(saved.messages[1].parts).toContainEqual(
        expect.objectContaining({
          type: 'text',
          text: 'Here is your todo app.',
        }),
      );
      // What the turn took and used: 10 input and 5 output tokens on the
      // default model (Sonnet 5.5, $2 and $10 per million).
      expect(saved.messages[1].metadata).toMatchObject({
        harness: 'claude-code',
        model: 'claude-sonnet-5-5',
        timing: { totalMs: expect.any(Number) },
        usage: {
          inputTokens: 10,
          outputTokens: 5,
          costUsd: expect.closeTo((10 * 2 + 5 * 10) / 1e6, 10),
        },
      });
      // The chat is named after its first message.
      expect(saved.title).toBe('Build a todo app');
    });
  });

  it('keeps the agent session for the next message, server-side only', async () => {
    const { body: chat } = await api().post('/api/chats').send({}).expect(201);
    await api()
      .post(`/api/chats/${chat.id}/messages`)
      .send(userMessage('u1', 'Build a todo app'))
      .buffer(true)
      .parse(readText)
      .expect(200);
    await vi.waitFor(async () => {
      const [row] = await getDatabase(app)
        .select()
        .from(chats)
        .where(eq(chats.id, chat.id));
      expect(row.resumeState).toEqual({ fake: 'resume-state' });
    });

    await api()
      .post(`/api/chats/${chat.id}/messages`)
      .send(userMessage('u2', 'Make it dark'))
      .buffer(true)
      .parse(readText)
      .expect(200);

    // The follow-up resumes the saved session instead of starting a new one.
    expect(agent.createSession).toHaveBeenLastCalledWith(
      expect.objectContaining({ resumeFrom: { fake: 'resume-state' } }),
    );
    const { body } = await api().get(`/api/chats/${chat.id}`).expect(200);
    expect(body).not.toHaveProperty('resumeState');
  });

  it('lets a page that reloads mid-turn pick up the reply (Redis)', async () => {
    agent.stream.mockImplementationOnce(async () =>
      replyStream(['Building', ' your', ' app.'], 100),
    );
    const { body: chat } = await api().post('/api/chats').send({}).expect(201);
    // No turn yet: nothing to resume.
    await api().get(`/api/chats/${chat.id}/stream`).expect(204);

    const turn = api()
      .post(`/api/chats/${chat.id}/messages`)
      .send(userMessage('u1', 'Build it'))
      .buffer(true)
      .parse(readText)
      .then((res) => res);

    // The "reloaded page", once the reply is underway: it gets the reply from
    // its start, then follows it live to the end.
    await setTimeout(300);
    const resumed = await vi.waitFor(
      () =>
        api()
          .get(`/api/chats/${chat.id}/stream`)
          .buffer(true)
          .parse(readText)
          .expect(200)
          .expect('content-type', /text\/event-stream/),
      { timeout: 5000 },
    );
    expect(resumed.body).toContain('data-sandbox'); // sent before it asked
    expect(resumed.body).toContain('"delta":"Building"');
    expect(resumed.body).toContain('"delta":" app."');
    expect(resumed.body).toContain('data: [DONE]');
    expect((await turn).body).toContain('"delta":" app."');

    // Once the turn is over, the reply comes from the database instead.
    await api().get(`/api/chats/${chat.id}/stream`).expect(204);
  });

  it('stops a turn and keeps the reply so far', async () => {
    let wrote!: () => void;
    const started = new Promise<void>((resolve) => (wrote = resolve));
    agent.stream.mockImplementationOnce(async ({ abortSignal }) =>
      endlessReply('Step one.', wrote, abortSignal),
    );
    const { body: chat } = await api().post('/api/chats').send({}).expect(201);
    // Nothing is running yet: stopping does nothing.
    await api().post(`/api/chats/${chat.id}/stop`).expect(204);

    const turn = api()
      .post(`/api/chats/${chat.id}/messages`)
      .send(userMessage('u1', 'Build it'))
      .buffer(true)
      .parse(readText)
      .then((res) => res);
    await started;
    await api().post(`/api/chats/${chat.id}/stop`).expect(204);

    // The stream ends cleanly, saying it was stopped.
    const { body } = await turn;
    expect(body).toContain('"delta":"Step one."');
    expect(body).toContain('"type":"abort"');
    expect(body).toContain('"stopped":"user"');
    expect(body).not.toContain('"type":"error"');
    // The partial reply is saved, and the chat takes the next message.
    await vi.waitFor(async () => {
      const saved = await getChat(chat.id);
      expect(saved.messages[1]).toMatchObject({
        role: 'assistant',
        metadata: { stopped: 'user' },
        parts: expect.arrayContaining([
          expect.objectContaining({ type: 'text', text: 'Step one.' }),
        ]),
      });
    });
    await api()
      .post(`/api/chats/${chat.id}/messages`)
      .send(userMessage('u2', 'Go on'))
      .buffer(true)
      .parse(readText)
      .expect(200);
  });

  it('pauses for a question, then the answer continues the same reply', async () => {
    agent.stream
      // The agent works for a moment (200 ms) before it asks.
      .mockImplementationOnce(async () => questionReply(100))
      .mockImplementationOnce(async () => replyStream(['Using React.']));
    const { body: chat } = await api().post('/api/chats').send({}).expect(201);

    // The agent asks: the turn ends with the question waiting for an answer.
    await api()
      .post(`/api/chats/${chat.id}/messages`)
      .send(userMessage('u1', 'Build a todo app'))
      .buffer(true)
      .parse(readText)
      .expect(200);
    const reply = await vi.waitFor(async () => {
      const saved = await getChat(chat.id);
      expect(saved.messages).toHaveLength(2);
      return saved.messages[1] as {
        id: string;
        parts: { type: string }[];
        metadata: { timing: Timing };
      };
    });
    expect(reply.parts).toContainEqual(
      expect.objectContaining({
        type: 'tool-askUserQuestions',
        state: 'input-available',
        toolCallId: 'q1',
      }),
    );

    // The user takes a second to answer.
    await setTimeout(1_000);
    const continued = await api()
      .post(`/api/chats/${chat.id}/messages`)
      .send({ message: withAnswer(reply) })
      .buffer(true)
      .parse(readText)
      .expect(200);
    expect(continued.body).toContain('Using React.');

    // The agent gets the answer as a trailing tool result, which is what
    // makes the harness continue its paused turn.
    const { messages: sent } = agent.stream.mock.lastCall![0];
    expect(sent?.at(-1)).toMatchObject({
      role: 'tool',
      content: [
        expect.objectContaining({ type: 'tool-result', toolCallId: 'q1' }),
      ],
    });
    expect(JSON.stringify(sent?.at(-1))).toContain('option-1');

    // Still one reply: the answer and what followed are part of it.
    await vi.waitFor(async () => {
      const saved = await getChat(chat.id);
      expect(saved.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
      expect(saved.messages[1].parts).toContainEqual(
        expect.objectContaining({
          type: 'tool-askUserQuestions',
          state: 'output-available',
        }),
      );
      expect(saved.messages[1].parts).toContainEqual(
        expect.objectContaining({ type: 'text', text: 'Using React.' }),
      );
      // Its time is the work before the question plus the work after the
      // answer: the second spent waiting for the answer doesn't count.
      const before = reply.metadata.timing;
      const { timing } = saved.messages[1].metadata as { timing: Timing };
      expect(before.totalMs).toBeGreaterThanOrEqual(200);
      expect(timing.firstTokenMs).toBe(before.firstTokenMs);
      expect(timing.totalMs).toBeGreaterThanOrEqual(before.totalMs);
      expect(timing.totalMs).toBeLessThan(before.totalMs + 1_000);
    });
  });

  it('gives a page that reloads after the answer the whole reply', async () => {
    agent.stream
      .mockImplementationOnce(async () => questionReply())
      // Slow, so the page reloads while the reply is still being written.
      .mockImplementationOnce(async () =>
        replyStream(['Using', ' React.'], 300),
      );
    const { body: chat } = await api().post('/api/chats').send({}).expect(201);
    await api()
      .post(`/api/chats/${chat.id}/messages`)
      .send(userMessage('u1', 'Build a todo app'))
      .buffer(true)
      .parse(readText)
      .expect(200);
    const reply = await vi.waitFor(async () => {
      const saved = await getChat(chat.id);
      expect(saved.messages).toHaveLength(2);
      return saved.messages[1];
    });

    const continued = api()
      .post(`/api/chats/${chat.id}/messages`)
      .send({ message: withAnswer(reply) })
      .buffer(true)
      .parse(readText)
      .then((res) => res);

    // The reloaded page rebuilds the reply from the resumed stream alone, so
    // the stream has the question as well as what came after the answer.
    await setTimeout(300);
    const resumed = await vi.waitFor(
      () =>
        api()
          .get(`/api/chats/${chat.id}/stream`)
          .buffer(true)
          .parse(readText)
          .expect(200),
      { timeout: 5000 },
    );
    const rebuilt = await readReply(resumed.body);
    expect(rebuilt?.id).toBe(reply.id);
    expect(rebuilt?.parts).toContainEqual(
      expect.objectContaining({
        type: 'tool-askUserQuestions',
        toolCallId: 'q1',
        state: 'output-available',
      }),
    );
    expect(rebuilt?.parts).toContainEqual(
      expect.objectContaining({ type: 'text', text: 'Using React.' }),
    );
    // The page that sent the answer has the question already: its stream
    // doesn't send it again.
    const { body } = await continued;
    expect(body).not.toContain('tool-input-available');
    expect(body).toContain('"delta":" React."');
  });

  it('keeps a reply that failed, with why and how long it ran', async () => {
    agent.stream.mockImplementationOnce(async () =>
      failingReply('Half a reply'),
    );
    const { body: chat } = await api().post('/api/chats').send({}).expect(201);

    const { body } = await api()
      .post(`/api/chats/${chat.id}/messages`)
      .send(userMessage('u1', 'Build it'))
      .buffer(true)
      .parse(readText)
      .expect(200);
    // The reply says it failed ahead of the error itself, where useChat
    // stops reading the stream.
    const error = body.indexOf('"type":"error"');
    expect(error).toBeGreaterThan(-1);
    expect(body.indexOf('"failed":"An error occurred."')).toBeGreaterThan(-1);
    expect(body.indexOf('"failed":"An error occurred."')).toBeLessThan(error);

    await vi.waitFor(async () => {
      const saved = await getChat(chat.id);
      expect(saved.messages[1]).toMatchObject({
        role: 'assistant',
        metadata: {
          failed: 'An error occurred.',
          timing: { totalMs: expect.any(Number) },
        },
        parts: expect.arrayContaining([
          expect.objectContaining({ type: 'text', text: 'Half a reply' }),
        ]),
      });
    });
  });

  it('keeps a turn that failed before the agent started', async () => {
    fakeSandboxes.acquire.mockRejectedValueOnce(
      new Error('Docker is not running'),
    );
    const { body: chat } = await api().post('/api/chats').send({}).expect(201);

    await api()
      .post(`/api/chats/${chat.id}/messages`)
      .send(userMessage('u1', 'Build it'))
      .buffer(true)
      .parse(readText)
      .expect(200);

    // Nothing streamed, but the reply is kept, so a reload still shows why.
    await vi.waitFor(async () => {
      const saved = await getChat(chat.id);
      expect(saved.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
      expect(saved.messages[1]).toMatchObject({
        parts: [],
        metadata: {
          failed: 'An error occurred.',
          timing: { totalMs: expect.any(Number) },
        },
      });
    });
    // And the chat takes the next message.
    await api()
      .post(`/api/chats/${chat.id}/messages`)
      .send(userMessage('u2', 'Try again'))
      .buffer(true)
      .parse(readText)
      .expect(200);
  });

  // The 1 MB image goes into Postgres as base64 and comes back with the chat,
  // which can take more than vitest's default 5 s on a busy machine.
  it(
    'saves attachments in the sandbox and shows images to the agent',
    {
      timeout: 30_000,
    },
    async () => {
      const { body: chat } = await api()
        .post('/api/chats')
        .send({})
        .expect(201);
      // A 1 MB image: well over the 100 KB default body limit.
      const image = Buffer.alloc(1024 * 1024, 7);
      const csv = Buffer.from('name,qty\nmilk,2\n');

      await api()
        .post(`/api/chats/${chat.id}/messages`)
        .send({
          message: {
            id: 'u1',
            role: 'user',
            parts: [
              attachment('logo.png', 'image/png', image),
              attachment('my data.csv', 'text/csv', csv),
              { type: 'text', text: 'Use these' },
            ],
          },
        })
        .buffer(true)
        .parse(readText)
        .expect(200);

      // Both files are in the project, under attachments/, with safe names.
      expect(fakeSandbox.writeBinaryFile).toHaveBeenCalledWith({
        path: '/workspace/app/attachments/logo.png',
        content: image,
      });
      expect(fakeSandbox.writeBinaryFile).toHaveBeenCalledWith({
        path: '/workspace/app/attachments/my-data.csv',
        content: csv,
      });
      // The agent gets the text first, naming the files, then only the image.
      const [prompt] = agent.stream.mock.lastCall![0].messages!;
      expect(prompt.content).toEqual([
        {
          type: 'text',
          text: 'Use these\n\nAttached files, saved in the project: attachments/logo.png, attachments/my-data.csv.',
        },
        expect.objectContaining({ type: 'file', mediaType: 'image/png' }),
      ]);
      // The message as sent is kept, so the chat still shows the attachments.
      const saved = await getChat(chat.id);
      expect(saved.messages[0].parts.map((part) => part.type)).toEqual([
        'file',
        'file',
        'text',
      ]);
    },
  );

  it('only takes attachments as data URLs, five at most', async () => {
    const { body: chat } = await api().post('/api/chats').send({}).expect(201);
    const send = (parts: object[]) =>
      api()
        .post(`/api/chats/${chat.id}/messages`)
        .send({ message: { id: 'u1', role: 'user', parts } });
    const text = { type: 'text', text: 'Hi' };
    const file = attachment('a.txt', 'text/plain', Buffer.from('a'));

    await send([
      { ...file, url: 'http://169.254.169.254/latest/meta-data' },
      text,
    ]).expect(400);
    await send([...Array(6).fill(file), text]).expect(400);
  });

  it('rejects invalid messages and unknown chats', async () => {
    const { body: chat } = await api().post('/api/chats').send({}).expect(201);
    const unknownChat = '/api/chats/00000000-0000-4000-8000-000000000000';

    await api()
      .post(`/api/chats/${chat.id}/messages`)
      .send({ message: { id: 'x', role: 'user', parts: [] } })
      .expect(400);
    await api()
      .post(`${unknownChat}/messages`)
      .send(userMessage('u1', 'Hello'))
      .expect(404);
    await api().get(`${unknownChat}/stream`).expect(404);
  });
});

describe('API restart during a turn (e2e)', () => {
  it('stops the turn and keeps its reply so far', async () => {
    const agent = fakeAgent('unused');
    let wrote!: () => void;
    const started = new Promise<void>((resolve) => (wrote = resolve));
    agent.stream.mockImplementationOnce(async ({ abortSignal }) =>
      endlessReply('Half done.', wrote, abortSignal),
    );
    const first = await createAppWith(agent);
    await resetDatabase(first);
    const { body: chat } = await request(first.getHttpServer())
      .post('/api/chats')
      .send({})
      .expect(201);
    const turn = request(first.getHttpServer())
      .post(`/api/chats/${chat.id}/messages`)
      .send(userMessage('u1', 'Build it'))
      .buffer(true)
      .parse(readText)
      .then((res) => res);
    await started;

    // What Ctrl+C or SIGTERM runs (main.ts enables the shutdown hooks).
    await first.close();
    expect((await turn).body).toContain('"stopped":"shutdown"');

    // The next API process has the reply so far.
    const second = await createAppWith(fakeAgent('unused'));
    const { body } = await request(second.getHttpServer())
      .get(`/api/chats/${chat.id}`)
      .expect(200);
    expect(body.messages[1]).toMatchObject({
      role: 'assistant',
      metadata: { stopped: 'shutdown' },
      parts: expect.arrayContaining([
        expect.objectContaining({ type: 'text', text: 'Half done.' }),
      ]),
    });
    await second.close();
  });
});
