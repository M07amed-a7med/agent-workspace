import { ArrowUpIcon, PaperclipIcon, SquareIcon } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from '@/components/ui/input-group';
import {
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS,
  PendingAttachment,
} from './attachments';

/**
 * The message field. Enter sends; Shift+Enter adds a new line. Files can be
 * attached with the paperclip, pasted, or dropped on it. While the agent
 * works, the send button becomes a stop button. While it waits for answers
 * to its questions, the field is off: the turn continues from there.
 */
export function Composer({
  onSend,
  onStop,
  busy,
  stopping,
  waitingForAnswer,
}: {
  onSend: (text: string, files: File[]) => void;
  onStop: () => void;
  busy: boolean;
  stopping: boolean;
  waitingForAnswer: boolean;
}) {
  const [text, setText] = useState('');
  // Images get an object URL for their thumbnail, released on remove or send.
  const [files, setFiles] = useState<{ file: File; preview?: string }[]>([]);
  const formRef = useRef<HTMLFormElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canSend =
    (text.trim().length > 0 || files.length > 0) && !busy && !waitingForAnswer;

  const attach = (added: FileList | null) => {
    const picked = Array.from(added ?? []);
    const tooBig = picked.find((file) => file.size > MAX_ATTACHMENT_BYTES);
    if (files.length + picked.length > MAX_ATTACHMENTS) {
      toast.error(`Attach at most ${MAX_ATTACHMENTS} files.`);
    } else if (tooBig) {
      toast.error(`${tooBig.name} is over 4 MB.`);
    } else {
      setFiles([
        ...files,
        ...picked.map((file) => ({
          file,
          preview: file.type.startsWith('image/')
            ? URL.createObjectURL(file)
            : undefined,
        })),
      ]);
    }
  };

  const detach = (index: number) => {
    const removed = files[index];
    if (removed?.preview) URL.revokeObjectURL(removed.preview);
    setFiles(files.filter((_, other) => other !== index));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSend) return;
    onSend(
      text.trim(),
      files.map(({ file }) => file),
    );
    for (const { preview } of files) if (preview) URL.revokeObjectURL(preview);
    setText('');
    setFiles([]);
  };

  return (
    <form
      ref={formRef}
      onSubmit={submit}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        if (!waitingForAnswer) attach(event.dataTransfer.files);
      }}
      className="w-full"
    >
      <InputGroup>
        {files.length > 0 && (
          <InputGroupAddon align="block-start" className="flex-wrap gap-1.5">
            {files.map(({ file, preview }, index) => (
              <PendingAttachment
                key={`${file.name}-${index}`}
                name={file.name}
                preview={preview}
                onRemove={() => detach(index)}
              />
            ))}
          </InputGroupAddon>
        )}
        <InputGroupTextarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          onPaste={(event) => {
            if (event.clipboardData.files.length === 0) return;
            event.preventDefault();
            attach(event.clipboardData.files);
          }}
          placeholder={
            waitingForAnswer
              ? 'Answer the question above to continue'
              : 'Ask the agent to build something…'
          }
          disabled={waitingForAnswer}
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
          <InputGroupButton
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={waitingForAnswer}
            onClick={() => fileInputRef.current?.click()}
          >
            <PaperclipIcon />
            <span className="sr-only">Attach files</span>
          </InputGroupButton>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            hidden
            onChange={(event) => {
              attach(event.target.files);
              // Picking the same file again should still add it.
              event.target.value = '';
            }}
          />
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
