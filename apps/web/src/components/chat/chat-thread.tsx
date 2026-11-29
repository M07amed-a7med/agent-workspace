import { useChat } from '@ai-sdk/react';
import { useQueryClient } from '@tanstack/react-query';
import { DefaultChatTransport, type UIMessage } from 'ai';
import { MessageCircleDashedIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Bubble, BubbleContent } from '@/components/ui/bubble';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Message, MessageContent } from '@/components/ui/message';
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from '@/components/ui/message-scroller';
import type { ChatWithMessages } from '@/lib/api';
import { chatKeys } from '@/lib/chats';
import { getErrorMessage, getMessageText } from '@/lib/messages';
import { AssistantMessage, Pending } from './assistant-message';
import { Composer } from './composer';

const EXAMPLE_PROMPTS = [
  'A todo app with dark mode',
  'A calculator with keyboard support',
  'A pomodoro timer',
];

/**
 * The conversation with the chat's agent. useChat sends each message to
 * POST /api/chats/:id/messages and renders the reply as it streams in.
 */
export function ChatThread({ chat }: { chat: ChatWithMessages }) {
  const queryClient = useQueryClient();
  const [sandboxStatus, setSandboxStatus] = useState<string>();
  // The title, the sidebar order and the sandbox status change during a turn.
  const refreshChats = () =>
    void queryClient.invalidateQueries({ queryKey: chatKeys.all });

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: `/api/chats/${chat.id}/messages`,
        // The agent keeps its own history, so only the newest message is sent.
        prepareSendMessagesRequest: ({ messages }) => ({
          body: { message: messages.at(-1) },
        }),
      }),
    [chat.id],
  );

  const { messages, sendMessage, status, error } = useChat({
    id: chat.id,
    messages: chat.messages as UIMessage[],
    transport,
    // Transient parts the API sends while it prepares the sandbox.
    onData: (part) => {
      if (part.type !== 'data-sandbox') return;
      const { status } = part.data as { status: string };
      setSandboxStatus(status);
      // The API has saved the message and named the chat by now.
      if (status === 'starting') refreshChats();
    },
    onFinish: () => refreshChats(),
  });

  const busy = status === 'submitted' || status === 'streaming';
  const send = (text: string) => void sendMessage({ text });

  return (
    <MessageScrollerProvider autoScroll>
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1">
          {messages.length === 0 ? (
            <Empty className="h-full">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <MessageCircleDashedIcon />
                </EmptyMedia>
                <EmptyTitle>What should we build?</EmptyTitle>
                <EmptyDescription>
                  The agent writes the code in its own sandbox. Watch the app
                  take shape in the preview.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent className="flex-row flex-wrap justify-center">
                {EXAMPLE_PROMPTS.map((prompt) => (
                  <Button
                    key={prompt}
                    variant="outline"
                    size="sm"
                    onClick={() => send(prompt)}
                  >
                    {prompt}
                  </Button>
                ))}
              </EmptyContent>
            </Empty>
          ) : (
            <MessageScroller>
              <MessageScrollerViewport>
                <MessageScrollerContent
                  aria-busy={busy}
                  className="mx-auto max-w-3xl gap-6 px-6 py-6"
                >
                  {messages.map((message, index) =>
                    message.role === 'user' ? (
                      <MessageScrollerItem
                        key={message.id}
                        messageId={message.id}
                        scrollAnchor
                      >
                        <Message align="end">
                          <MessageContent>
                            <Bubble align="end" variant="muted">
                              <BubbleContent>
                                {getMessageText(message)}
                              </BubbleContent>
                            </Bubble>
                          </MessageContent>
                        </Message>
                      </MessageScrollerItem>
                    ) : (
                      <MessageScrollerItem
                        key={message.id}
                        messageId={message.id}
                      >
                        <AssistantMessage
                          message={message}
                          streaming={busy && index === messages.length - 1}
                        />
                      </MessageScrollerItem>
                    ),
                  )}
                  {/* Before the reply exists. Once it does, it shows its own status. */}
                  {status === 'submitted' &&
                    messages.at(-1)?.role === 'user' && (
                      <Pending>
                        {sandboxStatus === 'starting'
                          ? 'Preparing the sandbox…'
                          : 'Starting the agent…'}
                      </Pending>
                    )}
                  {error && (
                    <p className="text-sm text-destructive">
                      {getErrorMessage(error)}
                    </p>
                  )}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              <MessageScrollerButton />
            </MessageScroller>
          )}
        </div>
        <div className="mx-auto w-full max-w-3xl px-6 pb-4">
          <Composer onSend={send} busy={busy} />
        </div>
      </div>
    </MessageScrollerProvider>
  );
}
