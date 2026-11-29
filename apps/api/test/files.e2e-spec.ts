import type { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { chats } from '../src/database/schema.js';
import { SandboxService } from '../src/sandbox/sandbox.service.js';
import { createTestApp, getDatabase, resetDatabase } from './test-app.js';

// The real API and database, with a fake sandbox that answers like one: `find`
// lists the project, `realpath` follows paths, and two files exist.

const FILES: Record<string, Uint8Array> = {
  '/workspace/app/src/App.tsx': new TextEncoder().encode(
    'export default function App() {}\n',
  ),
  '/workspace/app/logo.png': new Uint8Array([137, 80, 78, 71, 0, 1, 2]),
};

const fakeSandbox = {
  run: async ({ command }: { command: string }) => {
    if (command.startsWith('find ')) {
      return {
        exitCode: 0,
        stdout:
          'd\t4096\tsrc\nf\t33\tsrc/App.tsx\nf\t7\tlogo.png\nl\t9\tsecrets\n',
        stderr: '',
      };
    }
    const path = /^realpath -e -- '(.+)'$/.exec(command)?.[1] ?? '';
    // A symlink the agent could have made, pointing out of the project.
    if (path === '/workspace/app/secrets') {
      return { exitCode: 0, stdout: '/root/.secrets\n', stderr: '' };
    }
    return FILES[path]
      ? { exitCode: 0, stdout: `${path}\n`, stderr: '' }
      : { exitCode: 1, stdout: '', stderr: 'No such file or directory' };
  },
  stat: async ({ path }: { path: string }) =>
    FILES[path] ? { type: 'file', size: FILES[path].length } : null,
  readBinaryFile: async ({ path }: { path: string }) => FILES[path] ?? null,
};

describe('/api/chats/:id/files (e2e)', () => {
  let app: INestApplication<App>;
  const api = () => request(app.getHttpServer());

  /** A chat whose sandbox is running. */
  const createChatWithSandbox = async () => {
    const { body: chat } = await api().post('/api/chats').send({}).expect(201);
    await getDatabase(app)
      .update(chats)
      .set({ sandboxId: 'sandbox-1', sandboxStatus: 'ready' })
      .where(eq(chats.id, chat.id));
    return chat as { id: string };
  };

  beforeAll(async () => {
    app = await createTestApp((builder) =>
      builder.overrideProvider(SandboxService).useValue({
        connect: async (chat: { sandboxId: string | null }) =>
          chat.sandboxId ? fakeSandbox : null,
        destroy: async () => {},
      }),
    );
  });

  beforeEach(async () => {
    await resetDatabase(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('lists the project files', async () => {
    const chat = await createChatWithSandbox();

    const { body } = await api().get(`/api/chats/${chat.id}/files`).expect(200);

    expect(body).toEqual([
      { path: 'src', type: 'directory', size: 4096 },
      { path: 'src/App.tsx', type: 'file', size: 33 },
      { path: 'logo.png', type: 'file', size: 7 },
      { path: 'secrets', type: 'symlink', size: 9 },
    ]);
  });

  it('reads text files and tells binary files apart', async () => {
    const chat = await createChatWithSandbox();
    const read = (path: string) =>
      api().get(`/api/chats/${chat.id}/files/content`).query({ path });

    expect((await read('src/App.tsx').expect(200)).body).toEqual({
      path: 'src/App.tsx',
      size: 33,
      content: 'export default function App() {}\n',
    });
    expect((await read('logo.png').expect(200)).body).toEqual({
      path: 'logo.png',
      size: 7,
      content: null,
      reason: 'binary',
    });
  });

  it('only reads inside the project folder', async () => {
    const chat = await createChatWithSandbox();
    const read = (path: string) =>
      api().get(`/api/chats/${chat.id}/files/content`).query({ path });

    await read('../../etc/passwd').expect(400);
    await read('/etc/passwd').expect(400);
    await read('secrets').expect(400); // follows the symlink out
    await read('missing.txt').expect(404);
  });

  it('answers 409 when the chat has no sandbox yet', async () => {
    const { body: chat } = await api().post('/api/chats').send({}).expect(201);

    const { body } = await api().get(`/api/chats/${chat.id}/files`).expect(409);

    expect(body.message).toMatch(/no running sandbox/);
  });
});
