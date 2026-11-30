import { Link, useParams } from 'react-router';
import { AgentPicker } from '@/components/agent-picker';
import { ChatThread } from '@/components/chat/chat-thread';
import { ChatCost } from '@/components/chat/reply-stats';
import { WorkspacePanel, WorkspaceSheet } from '@/components/workspace-panel';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useMediaQuery } from '@/hooks/use-media-query';
import { ApiError } from '@/lib/api';
import { useChatDetails } from '@/lib/chats';

/**
 * One chat: the conversation on the left, its workspace on the right. On
 * narrow screens, a button in the header opens the workspace instead.
 */
export function ChatPage() {
  const { chatId = '' } = useParams();
  const chat = useChatDetails(chatId);
  // Tailwind's lg breakpoint, from where the workspace fits beside the chat.
  const wide = useMediaQuery('(min-width: 64rem)');

  if (chat.isPending) {
    return (
      <div className="flex-1 p-4">
        <Skeleton className="h-6 w-48" />
      </div>
    );
  }

  // A failed refresh keeps what is on screen (say, while the API restarts);
  // only a chat that never loaded, or no longer exists, shows the error.
  const missing = chat.error instanceof ApiError && chat.error.status === 404;
  if (!chat.data || missing) {
    return (
      <div className="m-auto flex flex-col items-center gap-2 text-center">
        <p>
          {missing
            ? 'This chat no longer exists.'
            : 'Could not load this chat.'}
        </p>
        <Button asChild variant="link">
          <Link to="/">Back to start</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-1">
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
          <h1 className="truncate font-medium">{chat.data.title}</h1>
          <div className="ml-auto flex shrink-0 items-center gap-3">
            <ChatCost messages={chat.data.messages} />
            <AgentPicker
              chat={chat.data}
              started={chat.data.messages.length > 0}
            />
            {!wide && <WorkspaceSheet chat={chat.data} />}
          </div>
        </header>
        {/* Keyed so each chat gets its own useChat state. */}
        <ChatThread key={chat.data.id} chat={chat.data} />
      </section>
      {wide && <WorkspacePanel chat={chat.data} />}
    </div>
  );
}
