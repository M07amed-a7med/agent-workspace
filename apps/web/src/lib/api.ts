// Typed calls to the NestJS API. The Vite dev server forwards /api to it.

export type SandboxStatus = 'none' | 'starting' | 'ready' | 'error';

export interface Chat {
  id: string;
  title: string;
  harness: string;
  model: string;
  sandboxStatus: SandboxStatus;
  /** Why the sandbox failed, when sandboxStatus is `error`. */
  sandboxError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  role: 'system' | 'user' | 'assistant';
  parts: unknown[];
  metadata?: unknown;
}

export interface ChatWithMessages extends Chat {
  messages: ChatMessage[];
}

/** A file or folder in the chat's project, e.g. src/App.tsx. */
export interface FileEntry {
  path: string;
  type: 'file' | 'directory' | 'symlink' | 'other';
  size: number;
}

/** A file's text, or why it isn't shown. */
export type FileContent =
  | { path: string; size: number; content: string }
  | {
      path: string;
      size: number;
      content: null;
      reason: 'binary' | 'too-large';
    };

/** A coding agent a chat can use, with its models (GET /api/catalog). */
export interface Harness {
  id: string;
  label: string;
  models: { id: string; label: string }[];
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...init?.headers },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      message?: string | string[];
    } | null;
    const message = Array.isArray(body?.message)
      ? body.message.join(', ')
      : (body?.message ?? response.statusText);
    throw new ApiError(response.status, message);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

export const api = {
  listChats: () => request<Chat[]>('/chats'),
  getChat: (id: string) => request<ChatWithMessages>(`/chats/${id}`),
  createChat: (
    body: { title?: string; harness?: string; model?: string } = {},
  ) => request<Chat>('/chats', { method: 'POST', body: JSON.stringify(body) }),
  updateChat: (
    id: string,
    body: { title?: string; harness?: string; model?: string },
  ) =>
    request<Chat>(`/chats/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteChat: (id: string) =>
    request<void>(`/chats/${id}`, { method: 'DELETE' }),
  getCatalog: () => request<Harness[]>('/catalog'),
  getPreview: (id: string) =>
    request<{ url: string; up: boolean }>(`/chats/${id}/preview`),
  listFiles: (id: string) => request<FileEntry[]>(`/chats/${id}/files`),
  readFile: (id: string, path: string) =>
    request<FileContent>(
      `/chats/${id}/files/content?${new URLSearchParams({ path })}`,
    ),
  /** Stops the agent's turn; the reply so far is kept. */
  stopTurn: (id: string) =>
    request<void>(`/chats/${id}/stop`, { method: 'POST' }),
};
