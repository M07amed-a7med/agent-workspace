import type { DynamicToolUIPart, ToolUIPart } from 'ai';
import {
  FileTextIcon,
  FilePenIcon,
  SearchIcon,
  TerminalIcon,
  WrenchIcon,
  type LucideIcon,
} from 'lucide-react';
import { CodeBlock, CodeBlockContent } from '@/components/ui/code-block';
import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from '@/components/ui/trace';

export type ToolPart = ToolUIPart | DynamicToolUIPart;

type Input = Record<string, unknown>;

/**
 * One tool call as a row: what the agent did, its state, and its details
 * (command output, file content, the edit) when expanded.
 */
export function ToolStep({
  part,
  streaming,
}: {
  part: ToolPart;
  streaming: boolean;
}) {
  const name =
    part.type === 'dynamic-tool' ? part.toolName : part.type.slice(5);
  const input = (part.input ?? {}) as Input;
  const { Icon, title, summary } = describe(name, input);
  const failed = part.state === 'output-error';
  const done = part.state === 'output-available';

  if (!done && !failed) {
    // Still running, or the turn was stopped before the tool finished.
    return (
      <TraceLine status={streaming ? 'running' : 'pending'}>
        <TraceIcon>
          <Icon />
        </TraceIcon>
        <TraceTitle>{title}</TraceTitle>
        {!streaming && <TraceDescription>stopped</TraceDescription>}
      </TraceLine>
    );
  }

  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>
        <TraceLine status={failed ? 'error' : undefined}>
          <TraceIcon>
            <Icon />
          </TraceIcon>
          <TraceTitle>{title}</TraceTitle>
          {summary && <TraceDescription>{summary}</TraceDescription>}
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <CodeBlock size="sm">
          <CodeBlockContent wrap className="max-h-64">
            {failed ? part.errorText : details(name, input, part.output)}
          </CodeBlockContent>
        </CodeBlock>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

/** A short title for the row, from the tool and its input. */
function describe(
  name: string,
  input: Input,
): { Icon: LucideIcon; title: string; summary?: string } {
  const file = String(input.file_path ?? input.path ?? '');
  switch (name) {
    case 'bash':
      return {
        Icon: TerminalIcon,
        title: String(input.description ?? input.command ?? 'Ran a command'),
      };
    case 'write':
      return {
        Icon: FilePenIcon,
        title: `Wrote ${file}`,
        summary: `+${lineCount(input.content)}`,
      };
    case 'edit':
      return {
        Icon: FilePenIcon,
        title: `Edited ${file}`,
        summary: `+${lineCount(input.new_string)} −${lineCount(input.old_string)}`,
      };
    case 'read':
      return { Icon: FileTextIcon, title: `Read ${file}` };
    case 'grep':
    case 'glob':
      return {
        Icon: SearchIcon,
        title: `Searched for ${String(input.pattern ?? '')}`,
      };
    case 'webSearch':
      return {
        Icon: SearchIcon,
        title: `Searched the web for ${String(input.query ?? '')}`,
      };
    default:
      return { Icon: WrenchIcon, title: name };
  }
}

/** What the expanded row shows. */
function details(name: string, input: Input, output: unknown): string {
  if (name === 'bash') {
    const { stdout = '', stderr = '' } = (output ?? {}) as {
      stdout?: string;
      stderr?: string;
    };
    return [`$ ${String(input.command ?? '')}`, stdout, stderr]
      .filter(Boolean)
      .join('\n');
  }
  if (name === 'write') return String(input.content ?? '');
  if (name === 'edit') {
    const lines = (text: unknown, sign: string) =>
      String(text ?? '')
        .split('\n')
        .map((line) => `${sign} ${line}`);
    return [
      ...lines(input.old_string, '-'),
      ...lines(input.new_string, '+'),
    ].join('\n');
  }
  if (typeof output === 'string') return output;
  return JSON.stringify({ input, output }, null, 2);
}

function lineCount(text: unknown): number {
  const value = String(text ?? '');
  return value ? value.split('\n').length : 0;
}
