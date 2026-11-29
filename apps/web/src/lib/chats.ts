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

export function useChat(id: string) {
  return useQuery({
    queryKey: chatKeys.detail(id),
    queryFn: () => api.getChat(id),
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
