import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';

// Server state for chats, cached by TanStack Query. Every change refetches
// the list, so the sidebar always matches the database.

export const chatKeys = {
  all: ['chats'] as const,
  detail: (id: string) => ['chats', id] as const,
};

export function useChats() {
  return useQuery({ queryKey: chatKeys.all, queryFn: api.listChats });
}

/**
 * One chat with its messages. Not kept after you leave the chat: the thread
 * copies the messages once when it opens, so it must open with fresh ones.
 */
export function useChatDetails(id: string) {
  return useQuery({
    queryKey: chatKeys.detail(id),
    queryFn: () => api.getChat(id),
    gcTime: 0,
  });
}

export function useCreateChat() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.createChat,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: chatKeys.all }),
  });
}

export function useRenameChat() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) =>
      api.updateChat(id, { title }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: chatKeys.all }),
  });
}

/**
 * Where the chat's app runs. Until its dev server answers (a moment after
 * the sandbox starts), it asks again every two seconds.
 */
export function usePreview(chatId: string) {
  return useQuery({
    queryKey: [...chatKeys.detail(chatId), 'preview'],
    queryFn: () => api.getPreview(chatId),
    refetchInterval: (query) => (query.state.data?.up ? false : 2_000),
  });
}

/**
 * The files in a chat's sandbox. Keyed under the chat, so the refresh after
 * each turn (which invalidates every chat query) reloads them too.
 */
export function useFiles(chatId: string) {
  return useQuery({
    queryKey: [...chatKeys.detail(chatId), 'files'],
    queryFn: () => api.listFiles(chatId),
  });
}

export function useFileContent(chatId: string, path: string) {
  return useQuery({
    queryKey: [...chatKeys.detail(chatId), 'files', path],
    queryFn: () => api.readFile(chatId, path),
  });
}

/** The agents and models a chat can use. Fixed while the app runs. */
export function useCatalog() {
  return useQuery({
    queryKey: ['catalog'],
    queryFn: api.getCatalog,
    staleTime: Infinity,
  });
}

export function useChangeAgent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      harness,
      model,
    }: {
      id: string;
      harness: string;
      model: string;
    }) => api.updateChat(id, { harness, model }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: chatKeys.all }),
  });
}

export function useDeleteChat() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.deleteChat,
    onSuccess: (_result, id) => {
      queryClient.removeQueries({ queryKey: chatKeys.detail(id) });
      return queryClient.invalidateQueries({ queryKey: chatKeys.all });
    },
  });
}
