import { useChat } from '@ai-sdk/react';
import { useQueryClient } from '@tanstack/react-query';
import {
  DefaultChatTransport,
  lastAssistantMessageIsCompleteWithToolCalls,
  type FileUIPart,
  type UIMessage,
} from 'ai';
import { MessageCircleDashedIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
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
import { api, type ChatWithMessages, type SandboxStatus } from '@/lib/api';
import { chatKeys } from '@/lib/chats';
import { getErrorMessage, getMessageText, isQuestion } from '@/lib/messages';
import { AssistantMessage, Pending } from './assistant-message';
import { MessageAttachments } from './attachments';
import { Composer } from './composer';
import type { QuestionsOutput } from './question-card';
import type { ReplyMetadata } from './reply-stats';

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
  // The title, the sidebar order, the sandbox status and the files change
  // during a turn.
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
        // Where `resume` asks for a reply that is still being written.
        prepareReconnectToStreamRequest: () => ({
          api: `/api/chats/${chat.id}/stream`,
        }),
      }),
    [chat.id],
  );

  const { messages, sendMessage, addToolOutput, status, error } = useChat({
    id: chat.id,
    messages: chat.messages as UIMessage[],
    transport,
    // On open, pick up a reply still being written, e.g. after a reload.
    resume: true,
    // Once the agent's questions have answers, send the reply back so the
    // paused turn continues.
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
    // Transient parts with the sandbox's status. It goes straight into the
    // cached chat, which this thread and the workspace panel show.
    onData: (part) => {
      if (part.type !== 'data-sandbox') return;
      const { status } = part.data as { status: SandboxStatus };
      queryClient.setQueryData<ChatWithMessages>(
        chatKeys.detail(chat.id),
        (cached) => cached && { ...cached, sandboxStatus: status },
      );
      // The API has also saved the message and named the chat by now.
      refreshChats();
    },
    onFinish: () => refreshChats(),
  });

  const busy = status === 'submitted' || status === 'streaming';
  const [stopRequested, setStopRequested] = useState(false);
  // The agent asked something and its turn is paused until it is answered.
  const lastMessage = messages.at(-1);
  const waitingForAnswer =
    !busy &&
    lastMessage?.role === 'assistant' &&
    lastMessage.parts.some(
      (part) =>
        isQuestion(part) && 'state' in part && part.state === 'input-available',
    );
  // A reply that failed says why itself. Other errors, such as a request the
  // API refused, show under the last message.
  const replyFailed =
    lastMessage?.role === 'assistant' &&
    Boolean((lastMessage.metadata as ReplyMetadata | undefined)?.failed);

  // useChat reads attachments as data URLs; the API copies them into the
  // sandbox and shows images to the agent.
  const send = (text: string, files: File[] = []) => {
    setStopRequested(false);
    const fileList = toFileList(files);
    void sendMessage(text ? { text, files: fileList } : { files: fileList });
  };

  const answer = (toolCallId: string, output: QuestionsOutput) => {
    setStopRequested(false);
    void addToolOutput({ tool: 'askUserQuestions', toolCallId, output });
  };

  // The API stops the agent; the stream then ends by itself with the reply
  // so far. (useChat's own stop() would only close this browser's
  // connection, and the turn would go on running on the server.)
  const stop = () => {
    setStopRequested(true);
    api.stopTurn(chat.id).catch(() => {
      setStopRequested(false);
      toast.error('Could not stop the agent. Try again.');
    });
  };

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
                  {/* Only messages go in here: the scroller tracks them to
                      bring each new user message to the top. Status lines
                      live inside the last message. */}
                  {messages.map((message, index) => {
                    const last = index === messages.length - 1;
                    const isUser = message.role === 'user';
                    return (
                      <MessageScrollerItem
                        key={message.id}
                        messageId={message.id}
                        scrollAnchor={isUser}
                        className="flex flex-col gap-6"
                      >
                        {isUser ? (
                          <UserMessage message={message} />
                        ) : (
                          <AssistantMessage
                            message={message}
                            streaming={busy && last}
                            onAnswer={last && !busy ? answer : undefined}
                          />
                        )}
                        {/* Until the reply exists; then it shows its own. */}
                        {last && isUser && status === 'submitted' && (
                          <Pending>
                            {chat.sandboxStatus === 'starting'
                              ? 'Preparing the sandbox…'
                              : 'Starting the agent…'}
                          </Pending>
                        )}
                        {last && error && !replyFailed && (
                          <p className="text-sm text-destructive">
                            {getErrorMessage(error)}
                          </p>
                        )}
                      </MessageScrollerItem>
                    );
                  })}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              <MessageScrollerButton />
            </MessageScroller>
          )}
        </div>
        <div className="mx-auto w-full max-w-3xl px-6 pb-4">
          <Composer
            onSend={send}
            onStop={stop}
            busy={busy}
            stopping={busy && stopRequested}
            waitingForAnswer={waitingForAnswer}
          />
        </div>
      </div>
    </MessageScrollerProvider>
  );
}

function UserMessage({ message }: { message: UIMessage }) {
  const text = getMessageText(message);
  const files = message.parts.filter(
    (part): part is FileUIPart => part.type === 'file',
  );
  return (
    <Message align="end">
      <MessageContent>
        {files.length > 0 && <MessageAttachments files={files} />}
        {text && (
          <Bubble align="end" variant="muted">
            <BubbleContent>{text}</BubbleContent>
          </Bubble>
        )}
      </MessageContent>
    </Message>
  );
}

/** useChat takes attachments as a FileList, which only DataTransfer makes. */
function toFileList(files: File[]): FileList {
  const transfer = new DataTransfer();
  for (const file of files) transfer.items.add(file);
  return transfer.files;
}
