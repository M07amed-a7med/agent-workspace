import { MessageSquarePlus } from 'lucide-react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { ChatListItem } from '@/components/chat-list-item';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useChats, useCreateChat } from '@/lib/chats';

/** The list of chats, newest first, with a button to start a new one. */
export function ChatSidebar() {
  const navigate = useNavigate();
  const chats = useChats();
  const createChat = useCreateChat();

  const newChat = () =>
    createChat.mutate(
      {},
      {
        onSuccess: (chat) => navigate(`/chats/${chat.id}`),
        onError: (error) =>
          toast.error(`Could not create a chat: ${error.message}`),
      },
    );

  return (
    <aside className="flex w-64 shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground">
      <div className="px-4 pt-4 pb-3 font-semibold">Agent Workspace</div>
      <div className="px-3 pb-3">
        <Button
          className="w-full"
          onClick={newChat}
          disabled={createChat.isPending}
        >
          <MessageSquarePlus />
          New chat
        </Button>
      </div>
      <nav className="flex-1 overflow-y-auto px-2 pb-3" aria-label="Chats">
        {chats.isPending ? (
          <div className="flex flex-col gap-2 px-2">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        ) : !chats.data ? (
          // Only when the list never loaded: a failed refresh keeps it.
          <p className="px-2 text-sm text-destructive">
            Could not load chats. Is the API running?
          </p>
        ) : chats.data.length === 0 ? (
          <p className="px-2 text-sm text-muted-foreground">No chats yet.</p>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {chats.data.map((chat) => (
              <ChatListItem key={chat.id} chat={chat} />
            ))}
          </ul>
        )}
      </nav>
    </aside>
  );
}
