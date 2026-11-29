import { MessageSquarePlus } from 'lucide-react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useCreateChat } from '@/lib/chats';

/** Shown when no chat is open. */
export function HomePage() {
  const navigate = useNavigate();
  const createChat = useCreateChat();

  const start = () =>
    createChat.mutate(
      {},
      {
        onSuccess: (chat) => navigate(`/chats/${chat.id}`),
        onError: (error) =>
          toast.error(`Could not create a chat: ${error.message}`),
      },
    );

  return (
    <div className="m-auto flex max-w-sm flex-col items-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-semibold">Agent Workspace</h1>
      <p className="text-muted-foreground">
        Chat with a coding agent that builds your app in its own sandbox, and
        watch the result live.
      </p>
      <Button onClick={start} disabled={createChat.isPending}>
        <MessageSquarePlus />
        New chat
      </Button>
    </div>
  );
}
