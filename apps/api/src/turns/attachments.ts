import type { FileUIPart, UIMessage } from 'ai';
import { posix } from 'node:path';
import type { OpenSandboxSession } from '../sandbox/opensandbox-session.js';
import { PROJECT_ROOT } from '../sandbox/sandbox.service.js';

/** Attachments are saved here, inside the project. */
const ATTACHMENTS_DIR = 'attachments';

/**
 * Saves the files the user attached into the sandbox project, where the agent
 * can open or use them (say, a logo for the app). Returns the message as the
 * agent gets it: the text, a line naming the saved files, then the images
 * inline so the model sees them. Harnesses accept only text and inline
 * images, and Pi wants the text before the images.
 */
export async function withAttachments(
  sandbox: OpenSandboxSession,
  message: UIMessage,
): Promise<UIMessage> {
  const files = message.parts.filter(
    (part): part is FileUIPart => part.type === 'file',
  );
  if (files.length === 0) return message;

  const names = new Set<string>();
  const paths = await Promise.all(
    files.map(async (file) => {
      const path = posix.join(ATTACHMENTS_DIR, uniqueName(file, names));
      await sandbox.writeBinaryFile({
        path: posix.join(PROJECT_ROOT, path),
        content: decodeDataUrl(file.url),
      });
      return path;
    }),
  );

  const text = message.parts
    .map((part) => (part.type === 'text' ? part.text : ''))
    .join('\n\n')
    .trim();
  const note = `Attached files, saved in the project: ${paths.join(', ')}.`;
  return {
    ...message,
    parts: [
      { type: 'text', text: text ? `${text}\n\n${note}` : note },
      ...files.filter((file) => file.mediaType.startsWith('image/')),
    ],
  };
}

/** The bytes of a data: URL (the schema only lets data: URLs through). */
function decodeDataUrl(url: string): Uint8Array {
  const comma = url.indexOf(',');
  const header = url.slice(0, comma);
  const data = url.slice(comma + 1);
  return header.endsWith(';base64')
    ? Buffer.from(data, 'base64')
    : Buffer.from(decodeURIComponent(data));
}

/**
 * A safe file name, unique within the message: letters, digits, dots, dashes
 * and underscores only, so it can't leave the attachments folder.
 */
function uniqueName(file: FileUIPart, taken: Set<string>): string {
  const base =
    (file.filename ?? '')
      .split(/[\\/]/)
      .at(-1)!
      .replace(/[^\w.-]+/g, '-')
      .replace(/^[.-]+/, '')
      .slice(0, 100) || 'attachment';
  let name = base;
  for (let n = 2; taken.has(name); n++) {
    const dot = base.lastIndexOf('.');
    name =
      dot > 0 ? `${base.slice(0, dot)}-${n}${base.slice(dot)}` : `${base}-${n}`;
  }
  taken.add(name);
  return name;
}
