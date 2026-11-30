import type { ReasoningUIPart, UIMessage } from 'ai';
import {
  CircleCheckIcon,
  CircleStopIcon,
  LoaderCircleIcon,
} from 'lucide-react';
import { useState } from 'react';
import { Markdown } from '@/components/markdown';
import { Message, MessageContent } from '@/components/ui/message';
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from '@/components/ui/trace';
import { isQuestion } from '@/lib/messages';
import { QuestionCard, type QuestionsOutput } from './question-card';
import { ReplyStats, type ReplyMetadata } from './reply-stats';
import { ToolStep, type ToolPart } from './tool-step';

type Part = UIMessage['parts'][number];
type Step = ReasoningUIPart | ToolPart;
type Block =
  | { kind: 'text'; text: string; key: number }
  | { kind: 'steps'; steps: Step[]; key: number }
  | { kind: 'question'; part: ToolPart; key: number };

/**
 * One reply from the agent, in the order it happened: text as markdown, each
 * run of reasoning and tool calls as one collapsible trace, and questions
 * for the user as a form.
 */
export function AssistantMessage({
  message,
  streaming,
  onAnswer,
}: {
  message: UIMessage;
  streaming: boolean;
  /** Set while the agent waits for answers to its questions. */
  onAnswer?: (toolCallId: string, output: QuestionsOutput) => void;
}) {
  const blocks = toBlocks(message.parts);
  // Set by the API: why a turn stopped, and what it took and used.
  const metadata = (message.metadata ?? {}) as ReplyMetadata;
  const { stopped, failed } = metadata;
  return (
    <Message>
      <MessageContent className="gap-3">
        {/* Until the first token arrives. */}
        {streaming && blocks.length === 0 && <Pending>Working…</Pending>}
        {blocks.map((block, index) =>
          block.kind === 'text' ? (
            <Markdown
              key={block.key}
              streaming={streaming && index === blocks.length - 1}
            >
              {block.text}
            </Markdown>
          ) : block.kind === 'question' ? (
            <QuestionCard
              key={block.key}
              part={block.part}
              onAnswer={
                onAnswer &&
                ((output) => onAnswer(block.part.toolCallId, output))
              }
            />
          ) : (
            <Trace key={block.key}>
              {block.steps.map((step, stepIndex) =>
                step.type === 'reasoning' ? (
                  <ReasoningStep
                    key={stepIndex}
                    part={step}
                    streaming={streaming}
                  />
                ) : (
                  <ToolStep key={stepIndex} part={step} streaming={streaming} />
                ),
              )}
            </Trace>
          ),
        )}
        {stopped && (
          <TraceLine>
            <TraceIcon>
              <CircleStopIcon />
            </TraceIcon>
            <TraceTitle>
              {stopped === 'shutdown'
                ? 'Stopped: the server restarted'
                : 'Stopped'}
            </TraceTitle>
          </TraceLine>
        )}
        {failed && <p className="text-sm text-destructive">{failed}</p>}
        {!streaming && (
          <ReplyStats
            metadata={metadata}
            askedQuestions={message.parts.some(isQuestion)}
          />
        )}
      </MessageContent>
    </Message>
  );
}

function toBlocks(parts: Part[]): Block[] {
  const blocks: Block[] = [];
  parts.forEach((part, key) => {
    if (part.type === 'text') {
      if (part.text.trim()) blocks.push({ kind: 'text', text: part.text, key });
      return;
    }
    if (isQuestion(part)) {
      blocks.push({ kind: 'question', part: part as ToolPart, key });
      return;
    }
    // The harness also reports each file Pi writes as a `fileChange` event;
    // the edit itself is already shown.
    if (part.type === 'dynamic-tool' && part.toolName === 'fileChange') return;
    const isStep =
      part.type === 'reasoning' ||
      part.type === 'dynamic-tool' ||
      part.type.startsWith('tool-');
    if (!isStep) return; // step-start and data parts aren't shown
    const last = blocks.at(-1);
    if (last?.kind === 'steps') last.steps.push(part as Step);
    else blocks.push({ kind: 'steps', steps: [part as Step], key });
  });
  return blocks;
}

/** A shimmering status line while the agent hasn't said anything yet. */
export function Pending({ children }: { children: string }) {
  return (
    <TraceLine status="running">
      <TraceTitle>{children}</TraceTitle>
    </TraceLine>
  );
}

/** The agent's thinking: open while it streams, collapsible afterwards. */
function ReasoningStep({
  part,
  streaming,
}: {
  part: ReasoningUIPart;
  streaming: boolean;
}) {
  // A stopped turn can leave a part marked as streaming.
  const running = streaming && part.state === 'streaming';
  const [open, setOpen] = useState<boolean>();
  return (
    <TraceCollapsible open={open ?? running} onOpenChange={setOpen}>
      <TraceCollapsibleTrigger>
        <TraceLine status={running ? 'running' : undefined}>
          <TraceIcon>
            {running ? (
              <LoaderCircleIcon className="animate-spin" />
            ) : (
              <CircleCheckIcon />
            )}
          </TraceIcon>
          <TraceTitle>{running ? 'Thinking' : 'Thought'}</TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      {part.text && (
        <TraceCollapsibleContent className="text-sm whitespace-pre-wrap text-muted-foreground">
          {part.text}
        </TraceCollapsibleContent>
      )}
    </TraceCollapsible>
  );
}
