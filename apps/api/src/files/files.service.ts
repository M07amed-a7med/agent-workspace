import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import { posix } from 'node:path';
import type { Database } from '../database/database.js';
import { chats } from '../database/schema.js';
import {
  shellQuote,
  type OpenSandboxSession,
} from '../sandbox/opensandbox-session.js';
import { SandboxService } from '../sandbox/sandbox.service.js';

/** The project folder in every sandbox, where the agents work. */
export const PROJECT_ROOT = '/workspace/app';
/** A runaway listing (say, a generated folder) stops here. */
const MAX_ENTRIES = 2_000;
/** Bigger files aren't shown in the viewer. */
const MAX_FILE_BYTES = 512 * 1024;

export type FileEntry = {
  /** Relative to the project folder, e.g. src/App.tsx. */
  path: string;
  type: 'file' | 'directory' | 'symlink' | 'other';
  size: number;
};

export type FileContent =
  | { path: string; size: number; content: string }
  | {
      path: string;
      size: number;
      content: null;
      reason: 'binary' | 'too-large';
    };

/**
 * Read-only access to the files in a chat's sandbox, for the file browser.
 * Only the project folder is reachable: paths are checked here, then again in
 * the sandbox once symlinks are followed.
 */
@Injectable()
export class FilesService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly sandboxes: SandboxService,
  ) {}

  /** The project's files and folders, without dependencies and git data. */
  async list(chatId: string): Promise<FileEntry[]> {
    const sandbox = await this.open(chatId);
    // One command for the whole tree: type, size and path of each entry.
    const { stdout } = await sandbox.run({
      command:
        `find . -mindepth 1 \\( -name node_modules -o -name .git \\) -prune ` +
        `-o -printf '%y\\t%s\\t%P\\n' | head -n ${MAX_ENTRIES}`,
      workingDirectory: PROJECT_ROOT,
    });
    return stdout.split('\n').flatMap(parseFindLine);
  }

  /** One file's text, or why it isn't shown. */
  async read(chatId: string, path: string): Promise<FileContent> {
    const relative = toProjectPath(path);
    const sandbox = await this.open(chatId);
    const resolved = await sandbox.run({
      command: `realpath -e -- ${shellQuote(posix.join(PROJECT_ROOT, relative))}`,
    });
    if (resolved.exitCode !== 0) {
      throw new NotFoundException(`${relative} doesn't exist.`);
    }
    // A symlink could point anywhere in the sandbox.
    const realPath = resolved.stdout.trim();
    if (!realPath.startsWith(`${PROJECT_ROOT}/`)) {
      throw new BadRequestException(`${relative} is outside the project.`);
    }

    const info = await sandbox.stat({ path: realPath });
    if (info?.type !== 'file') {
      throw new BadRequestException(`${relative} is not a file.`);
    }
    if (info.size > MAX_FILE_BYTES) {
      return {
        path: relative,
        size: info.size,
        content: null,
        reason: 'too-large',
      };
    }
    const bytes = await sandbox.readBinaryFile({ path: realPath });
    if (!bytes) throw new NotFoundException(`${relative} doesn't exist.`);
    // Text files have no NUL bytes; images and other binaries do.
    if (bytes.subarray(0, 8_000).includes(0)) {
      return {
        path: relative,
        size: info.size,
        content: null,
        reason: 'binary',
      };
    }
    return {
      path: relative,
      size: info.size,
      content: new TextDecoder().decode(bytes),
    };
  }

  /** The chat's sandbox. 404 for an unknown chat, 409 when it has none. */
  private async open(chatId: string): Promise<OpenSandboxSession> {
    const [chat] = await this.db
      .select({ id: chats.id, sandboxId: chats.sandboxId })
      .from(chats)
      .where(eq(chats.id, chatId));
    if (!chat) throw new NotFoundException(`Chat ${chatId} not found.`);
    const sandbox = await this.sandboxes.connect(chat);
    if (!sandbox) {
      throw new ConflictException(
        'This chat has no running sandbox. Send a message to start one.',
      );
    }
    return sandbox;
  }
}

/**
 * A path inside the project, like src/App.tsx. Rejects absolute paths and
 * any `..` that climbs out of the project folder.
 */
export function toProjectPath(path: string): string {
  const normalized = posix.normalize(path.replaceAll('\\', '/'));
  if (
    normalized.startsWith('/') ||
    normalized === '.' ||
    normalized === '..' ||
    normalized.startsWith('../')
  ) {
    throw new BadRequestException(
      'Give a path inside the project, like src/App.tsx.',
    );
  }
  return normalized;
}

/** One line of `find -printf '%y\t%s\t%P\n'`: type, size and path. */
function parseFindLine(line: string): FileEntry[] {
  const [kind, size, ...rest] = line.split('\t');
  const path = rest.join('\t');
  if (!path) return [];
  const type =
    kind === 'f'
      ? 'file'
      : kind === 'd'
        ? 'directory'
        : kind === 'l'
          ? 'symlink'
          : 'other';
  return [{ path, type, size: Number(size) || 0 }];
}
