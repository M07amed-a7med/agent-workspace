import type { FileUIPart } from 'ai';
import { FileIcon, XIcon } from 'lucide-react';

/** The same limits as the API (see turns.schemas.ts there). */
export const MAX_ATTACHMENTS = 5;
export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024;

/** The files on a sent message: images as thumbnails, others by name. */
export function MessageAttachments({ files }: { files: FileUIPart[] }) {
  return (
    <div className="flex flex-wrap justify-end gap-2">
      {files.map((file, index) =>
        file.mediaType.startsWith('image/') ? (
          <img
            key={index}
            src={file.url}
            alt={file.filename ?? 'Attached image'}
            className="max-h-32 max-w-48 rounded-lg border object-cover"
          />
        ) : (
          <FileChip key={index} name={file.filename ?? 'File'} />
        ),
      )}
    </div>
  );
}

/** A file picked in the composer, not sent yet. */
export function PendingAttachment({
  name,
  preview,
  onRemove,
}: {
  name: string;
  /** An object URL for images. */
  preview?: string;
  onRemove: () => void;
}) {
  return (
    <span className="flex items-center gap-1.5 rounded-md border bg-background py-1 pr-1 pl-1.5 text-xs">
      {preview ? (
        <img src={preview} alt="" className="size-6 rounded object-cover" />
      ) : (
        <FileIcon className="size-4 text-muted-foreground" />
      )}
      <span className="max-w-32 truncate">{name}</span>
      <button
        type="button"
        onClick={onRemove}
        className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <XIcon className="size-3.5" />
        <span className="sr-only">Remove {name}</span>
      </button>
    </span>
  );
}

function FileChip({ name }: { name: string }) {
  return (
    <span className="flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs">
      <FileIcon className="size-4 text-muted-foreground" />
      <span className="max-w-40 truncate">{name}</span>
    </span>
  );
}
