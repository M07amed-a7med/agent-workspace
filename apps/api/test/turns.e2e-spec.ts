import type { INestApplication } from '@nestjs/common';
import { simulateReadableStream, streamText } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AgentsService } from '../src/agents/agents.service.js';
import { chats } from '../src/database/schema.js';
import { SandboxService } from '../src/sandbox/sandbox.service.js';
import { createTestApp, getDatabase, resetDatabase } from './test-app.js';

// The real API, database and AI SDK streaming, with Claude Code and the
// sandbox replaced by fakes: a scripted model answers instead of the agent.

/** A HarnessAgent stand-in whose reply is always `reply`. */
function fakeAgent(reply: string) {
  return {
    createSession: vi.fn(async () => ({
      detach: async () => ({ fake: 'resume-state' }),
    })),
    stream: vi.fn(async () =>
      streamText({
        model: new MockLanguageModelV4({
          doStream: async () => ({
            stream: simulateReadableStream({
              chunks: [
                { type: 'stream-start', warnings: [] },
                { type: 'text-start', id: 't1' },
                { type: 'text-delta', id: 't1', delta: reply },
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
      }),
    ),
  };
}

const fakeSandboxes = {
  acquire: vi.fn(async () => ({
    sandbox: {},
    created: false,
  })),
  destroy: vi.fn(),
};

/** Reads a whole Server-Sent Events response as text. */
const readText = (
  res: request.Response,
  done: (error: Error | null, body: string) => void,
) => {
  let body = '';
  res.on('data', (chunk: Buffer) => (body += chunk.toString()));
  res.on('end', () => done(null, body));
};

describe('POST /api/chats/:id/messages (e2e)', () => {
  let app: INestApplication<App>;
  const agent = fakeAgent('Here is your todo app.');
  const api = () => request(app.getHttpServer());

  const userMessage = (id: string, text: string) => ({
    message: { id, role: 'user', parts: [{ type: 'text', text }] },
  });

  const getChat = async (id: string) =>
    (await api().get(`/api/chats/${id}`).expect(200)).body as {
      title: string;
      messages: { role: string; parts: { type: string; text?: string }[] }[];
    };

  beforeAll(async () => {
    app = await createTestApp((builder) =>
      builder
        .overrideProvider(AgentsService)
        .useValue({ get: () => agent })
        .overrideProvider(SandboxService)
        .useValue(fakeSandboxes),
    );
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

  it('rejects invalid messages and unknown chats', async () => {
    const { body: chat } = await api().post('/api/chats').send({}).expect(201);

    await api()
      .post(`/api/chats/${chat.id}/messages`)
      .send({ message: { id: 'x', role: 'user', parts: [] } })
      .expect(400);
    await api()
      .post('/api/chats/00000000-0000-4000-8000-000000000000/messages')
      .send(userMessage('u1', 'Hello'))
      .expect(404);
  });
});
