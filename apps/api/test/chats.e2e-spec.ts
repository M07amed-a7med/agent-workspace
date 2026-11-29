import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { messages } from '../src/database/schema.js';
import { createTestApp, getDatabase, resetDatabase } from './test-app.js';

describe('/api/chats (e2e)', () => {
  let app: INestApplication<App>;
  const api = () => request(app.getHttpServer());
  const createChat = async (body: object = {}) =>
    (await api().post('/api/chats').send(body).expect(201)).body as {
      id: string;
    };

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('creates chats with defaults and lists the newest first', async () => {
    const { body: first } = await api().post('/api/chats').send({}).expect(201);
    expect(first).toMatchObject({
      title: 'New chat',
      harness: 'claude-code',
      model: 'claude-sonnet-5-5',
    });
    await createChat({ title: 'Todo app', model: 'claude-haiku-5-5' });

    const { body: list } = await api().get('/api/chats').expect(200);

    expect(list.map((chat: { title: string }) => chat.title)).toEqual([
      'Todo app',
      'New chat',
    ]);
  });

  it('rejects invalid input', async () => {
    await api().post('/api/chats').send({ harness: 'unknown' }).expect(400);
    await api().post('/api/chats').send({ title: '   ' }).expect(400);
    await api().post('/api/chats').send({ model: 'gpt-5' }).expect(400);
    await api().get('/api/chats/not-a-uuid').expect(400);
  });

  it('returns a chat with its messages in order', async () => {
    const chat = await createChat();
    const user = {
      id: 'm1',
      role: 'user' as const,
      parts: [{ type: 'text', text: 'Build a todo app' }],
    };
    const assistant = {
      id: 'm2',
      role: 'assistant' as const,
      parts: [{ type: 'text', text: 'On it.' }],
      metadata: { model: 'claude-sonnet-5-5' },
    };
    await getDatabase(app)
      .insert(messages)
      .values([
        { ...user, chatId: chat.id },
        { ...assistant, chatId: chat.id },
      ]);

    const { body } = await api().get(`/api/chats/${chat.id}`).expect(200);

    expect(body.messages).toEqual([user, assistant]);
  });

  it('renames a chat and changes its model', async () => {
    const chat = await createChat();

    const { body } = await api()
      .patch(`/api/chats/${chat.id}`)
      .send({ title: 'Calculator', model: 'claude-opus-5-5' })
      .expect(200);

    expect(body).toMatchObject({
      title: 'Calculator',
      model: 'claude-opus-5-5',
    });
    await api()
      .patch(`/api/chats/${chat.id}`)
      .send({ model: 'gpt-5' })
      .expect(400);
    await api().patch(`/api/chats/${chat.id}`).send({}).expect(400);
    await api()
      .patch('/api/chats/00000000-0000-4000-8000-000000000000')
      .send({ title: 'Missing' })
      .expect(404);
  });

  it('lists the agents and their models', async () => {
    const { body } = await api().get('/api/catalog').expect(200);

    expect(body.map((harness: { id: string }) => harness.id)).toEqual([
      'claude-code',
      'pi',
    ]);
    expect(body[1].models[0]).toEqual({
      id: 'anthropic/claude-sonnet-5-5',
      label: 'Sonnet 5.5',
    });
  });

  it('changes the agent only before the first message', async () => {
    const chat = await createChat();

    // A new agent comes with its default model.
    const { body } = await api()
      .patch(`/api/chats/${chat.id}`)
      .send({ harness: 'pi' })
      .expect(200);
    expect(body).toMatchObject({
      harness: 'pi',
      model: 'anthropic/claude-sonnet-5-5',
    });
    // A model must belong to the chat's agent.
    await api()
      .patch(`/api/chats/${chat.id}`)
      .send({ model: 'claude-opus-5-5' })
      .expect(400);

    // Once the chat has messages, the model can still change, the agent not.
    await getDatabase(app)
      .insert(messages)
      .values({
        id: 'm1',
        chatId: chat.id,
        role: 'user',
        parts: [{ type: 'text', text: 'Hi' }],
      });
    await api()
      .patch(`/api/chats/${chat.id}`)
      .send({ model: 'anthropic/claude-haiku-5-5' })
      .expect(200);
    await api()
      .patch(`/api/chats/${chat.id}`)
      .send({ harness: 'claude-code' })
      .expect(409);
  });

  it('deletes a chat together with its messages', async () => {
    const chat = await createChat();
    await getDatabase(app)
      .insert(messages)
      .values({ id: 'm1', chatId: chat.id, role: 'user', parts: [] });

    await api().delete(`/api/chats/${chat.id}`).expect(204);

    await api().get(`/api/chats/${chat.id}`).expect(404);
    expect(await getDatabase(app).select().from(messages)).toEqual([]);
    await api().delete(`/api/chats/${chat.id}`).expect(404);
  });

  it('keeps chats when the API restarts', async () => {
    const chat = await createChat({ title: 'Survives a restart' });

    await app.close();
    app = await createTestApp();

    const { body } = await api().get(`/api/chats/${chat.id}`).expect(200);
    expect(body.title).toBe('Survives a restart');
  });
});
