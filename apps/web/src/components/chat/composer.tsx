import { ArrowUpIcon, SquareIcon } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from '@/components/ui/input-group';

/**
 * The message field. Enter sends; Shift+Enter adds a new line. While the
 * agent works, the send button becomes a stop button.
 */
export function Composer({
  onSend,
  onStop,
  busy,
  stopping,
}: {
  onSend: (text: string) => void;
  onStop: () => void;
  busy: boolean;
  stopping: boolean;
}) {
  const [text, setText] = useState('');
  const formRef = useRef<HTMLFormElement>(null);
  const canSend = text.trim().length > 0 && !busy;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSend) return;
    onSend(text.trim());
    setText('');
  };

  return (
    <form ref={formRef} onSubmit={submit} className="w-full">
      <InputGroup>
        <InputGroupTextarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Ask the agent to build something…"
          aria-label="Message"
          className="min-h-14"
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              formRef.current?.requestSubmit();
            }
          }}
        />
        <InputGroupAddon align="block-end" className="pt-1">
          {busy ? (
            <InputGroupButton
              type="button"
              variant="default"
              size="icon-sm"
              disabled={stopping}
              onClick={onStop}
              className="ml-auto"
            >
              <SquareIcon className="fill-current" />
              <span className="sr-only">
                {stopping ? 'Stopping' : 'Stop the agent'}
              </span>
            </InputGroupButton>
          ) : (
            <InputGroupButton
              type="submit"
              variant="default"
              size="icon-sm"
              disabled={!canSend}
              className="ml-auto"
            >
              <ArrowUpIcon />
              <span className="sr-only">Send</span>
            </InputGroupButton>
          )}
        </InputGroupAddon>
      </InputGroup>
    </form>
  );
}
