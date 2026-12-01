import {
  type BeforeApplicationShutdown,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  getHarnessErrorMessage,
  type HarnessAgent,
  type HarnessAgentSession,
} from '@ai-sdk/harness/agent';
import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  toUIMessageStream,
  UI_MESSAGE_STREAM_HEADERS,
  type UIMessage,
} from 'ai';
import { and, asc, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { AgentsService } from '../agents/agents.service.js';
import type { HarnessId } from '../agents/catalog.js';
import { getConfig } from '../config.js';
import type { Database } from '../database/database.js';
import { chats, messages, type Chat } from '../database/schema.js';
import type { OpenSandboxSession } from '../sandbox/opensandbox-session.js';
import { SandboxService } from '../sandbox/sandbox.service.js';
import { StreamsService } from '../streams/streams.service.js';
import { withAttachments } from './attachments.js';
import { withReplay } from './replay.js';
import { readTiming, TurnTiming, type ReplyTiming } from './timing.js';
import { measureUsage, type TurnUsage } from './usage.js';

/**
 * Runs one agent turn: the user's message goes to the chat's coding agent
 * inside its sandbox, and the reply streams back to the browser as AI SDK UI
 * message chunks over Server-Sent Events.
 */
@Injectable()
export class TurnsService implements BeforeApplicationShutdown {
  private readonly logger = new Logger(TurnsService.name);
  /** Turns in progress, by chat id. A chat runs one turn at a time. */
  private readonly running = new Map<string, RunningTurn>();

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly sandboxes: SandboxService,
    private readonly agents: AgentsService,
    private readonly streams: StreamsService,
  ) {}

  async start(chatId: string, message: UIMessage): Promise<Response> {
    const [chat] = await this.db
      .select()
      .from(chats)
      .where(eq(chats.id, chatId));
    if (!chat) throw new NotFoundException(`Chat ${chatId} not found.`);
    if (this.running.has(chatId)) {
      throw new ConflictException('The agent is still working on this chat.');
    }
    if (!getConfig().ANTHROPIC_API_KEY) {
      throw new ServiceUnavailableException(
        'ANTHROPIC_API_KEY is not set. Add it to .env and restart the API.',
      );
    }

    const history = await this.loadMessages(chatId);
    await this.saveMessage(chatId, message);
    await this.touchChat(chat, message);
    // Remembered until the turn ends, so a reloaded page can resume it.
    const streamId = randomUUID();
    await this.setActiveStream(chatId, streamId);

    const abort = new AbortController();
    let markEnded!: () => void;
    const ended = new Promise<void>((resolve) => (markEnded = resolve));
    this.running.set(chatId, { abort, ended });
    const timing = new TurnTiming(
      // A reply continued after the user answered its question adds to the
      // time it took before.
      message.role === 'assistant'
        ? readTiming(history.find((m) => m.id === message.id)?.metadata)
        : undefined,
    );
    let usage: TurnUsage | undefined;
    /** Why the turn failed, for the user, and how long it ran until then. */
    let failure: { failed: string; timing: ReplyTiming } | undefined;
    const fail = (error: unknown) => {
      if (!failure) {
        // The user sees a short reason; the log keeps the error itself.
        this.logger.warn(
          `Turn in chat ${chatId} failed: ${error instanceof Error ? error.message : String(error)}`,
        );
        failure = {
          failed: getHarnessErrorMessage(error),
          timing: timing.summary(),
        };
      }
      return failure;
    };

    const stream = createUIMessageStream({
      // Persistence mode: onEnd receives the complete assistant message.
      originalMessages: upsert(history, message),
      execute: async ({ writer }) => {
        // A failure goes into the reply, with how long it ran, ahead of the
        // error itself: useChat stops reading the stream at the error.
        const reportFailure = (error: unknown) =>
          writer.write({
            type: 'message-metadata',
            messageMetadata: fail(error),
          });
        let session: HarnessAgentSession | undefined;
        try {
          // The sandbox's status goes to the browser as it changes
          // ("starting" only when a new one is created). Transient parts
          // aren't saved in the message.
          const { sandbox, created } = await this.sandboxes.acquire(
            chat,
            (status) =>
              writer.write({
                type: 'data-sandbox',
                data: { status },
                transient: true,
              }),
          );
          timing.sandboxReady();
          // Attached files go into the sandbox; the agent gets text and
          // images.
          const prompt =
            message.role === 'user'
              ? await withAttachments(sandbox, message)
              : message;

          const agent = this.agents.get(chat.harness as HarnessId, chat.model);
          // A new sandbox has none of the old session's files, so start fresh.
          const resumeFrom = created ? undefined : chat.resumeState;
          session = await this.openSession(agent, chatId, sandbox, resumeFrom);
          const agentSession = session;
          const result = await agent.stream({
            session: agentSession,
            // The agent keeps its own history, so only the new message goes in.
            messages: await convertToModelMessages([prompt]),
            abortSignal: abort.signal,
          });
          writer.merge(
            toUIMessageStream({
              stream: result.stream,
              onError: getHarnessErrorMessage,
              messageMetadata: ({ part }) => {
                // The first output of any kind: text, thinking or a tool call.
                if (
                  part.type === 'text-delta' ||
                  part.type === 'reasoning-delta' ||
                  part.type === 'tool-input-start' ||
                  part.type === 'tool-call'
                ) {
                  timing.firstToken();
                }
                if (part.type === 'start') {
                  return { harness: chat.harness, model: chat.model };
                }
                if (part.type === 'finish') return { timing: timing.summary() };
                // Stopped: the reply ends here, and says why.
                if (part.type === 'abort') {
                  return {
                    stopped: abort.signal.reason as StopReason,
                    timing: timing.summary(),
                  };
                }
                if (part.type === 'error') reportFailure(part.error);
                return undefined;
              },
              onEnd: async ({ outcome }) => {
                writer.setOutcome(outcome);
                // Tokens and cost are known once the turn is over; they go
                // into the reply's metadata, live and in the database. A turn
                // paused on a question has none yet: Claude Code reports them
                // when the turn ends, after the answer.
                if (outcome.status === 'completed') {
                  try {
                    const measured = measureUsage(
                      chat.model,
                      await result.totalUsage,
                    );
                    if (measured.inputTokens + measured.outputTokens > 0) {
                      usage = measured;
                      writer.write({
                        type: 'message-metadata',
                        messageMetadata: { usage },
                      });
                    }
                  } catch (error) {
                    this.logger.warn(
                      `No usage for this turn: ${String(error)}`,
                    );
                  }
                }
                await this.park(chatId, agentSession);
              },
            }),
          );
        } catch (error) {
          reportFailure(error);
          if (session) await this.park(chatId, session);
          throw error;
        }
      },
      onError: getHarnessErrorMessage,
      // Runs however the turn ends: completed, stopped (aborted) or failed.
      onEnd: async ({ responseMessage, outcome }) => {
        try {
          if (outcome.status === 'failed') fail(outcome.error);
          // A failed reply is kept even when it's empty, so that it still
          // says what happened after a reload.
          const reply = failure
            ? {
                ...responseMessage,
                metadata: {
                  ...(responseMessage.metadata as object | undefined),
                  ...failure,
                },
              }
            : responseMessage;
          if (reply.parts.length > 0 || failure) {
            await this.saveMessage(chatId, reply);
          }
          // The reply is saved: a page that loads now gets it from the database.
          await this.clearActiveStream(chatId, streamId);
          this.logger.log(
            `Turn in chat ${chatId} ${outcome.status}: ${timing.describe()}` +
              (usage
                ? `, ${usage.inputTokens} input and ${usage.outputTokens} output tokens, $${usage.costUsd?.toFixed(4) ?? '?'}`
                : ''),
          );
        } finally {
          this.running.delete(chatId);
          markEnded();
        }
      },
    });

    return createUIMessageStreamResponse({
      stream,
      // Comments every 15 s keep the connection open during long tool calls.
      keepAliveMs: 15_000,
      // A second copy of the stream, read here on the server: it keeps the
      // turn running if the browser goes away, and resume() replays it. A
      // reply continued after an answer streams only what comes next, so its
      // copy starts with the reply so far: a reloaded page gets all of it.
      consumeSseStream: ({ stream: copy }) =>
        this.streams.keep(
          streamId,
          message.role === 'assistant' ? withReplay(message, copy) : copy,
        ),
    });
  }

  /**
   * Stops the chat's turn, if one is running. The agent is interrupted in its
   * sandbox, the reply ends with what it has so far, and that is saved.
   */
  stop(chatId: string): void {
    this.running.get(chatId)?.abort.abort('user' satisfies StopReason);
  }

  /**
   * On shutdown (Ctrl+C, SIGTERM, a watch-mode restart) and before the HTTP
   * server closes, stop the running turns so their replies so far are saved
   * and their streams end.
   */
  async beforeApplicationShutdown(): Promise<void> {
    const turns = [...this.running.values()];
    for (const turn of turns) turn.abort.abort('shutdown' satisfies StopReason);
    await Promise.race([
      Promise.all(turns.map((turn) => turn.ended)),
      // At most 5 s; the timer alone doesn't keep the process alive.
      setTimeout(5_000, undefined, { ref: false }),
    ]);
  }

  /**
   * The reply the agent is writing now, from its start, for a page that
   * reloaded mid-turn (useChat's `resume`). 204 when no turn is running.
   */
  async resume(chatId: string): Promise<Response> {
    const [chat] = await this.db
      .select({ activeStreamId: chats.activeStreamId })
      .from(chats)
      .where(eq(chats.id, chatId));
    if (!chat) throw new NotFoundException(`Chat ${chatId} not found.`);
    const stream = chat.activeStreamId
      ? await this.streams.resume(chat.activeStreamId)
      : null;
    if (!stream) return new Response(null, { status: 204 });
    return new Response(stream.pipeThrough(new TextEncoderStream()), {
      headers: UI_MESSAGE_STREAM_HEADERS,
    });
  }

  private async setActiveStream(chatId: string, streamId: string) {
    await this.db
      .update(chats)
      .set({ activeStreamId: streamId })
      .where(eq(chats.id, chatId));
  }

  private async clearActiveStream(chatId: string, streamId: string) {
    await this.db
      .update(chats)
      .set({ activeStreamId: null })
      // Only if no newer turn has replaced it.
      .where(and(eq(chats.id, chatId), eq(chats.activeStreamId, streamId)));
  }

  /** Resumes the chat's agent session, or starts a new one if that fails. */
  private async openSession(
    agent: HarnessAgent,
    chatId: string,
    sandboxSession: OpenSandboxSession,
    resumeFrom: unknown,
  ): Promise<HarnessAgentSession> {
    if (resumeFrom) {
      try {
        return await agent.createSession({
          sessionId: chatId,
          sandboxSession,
          resumeFrom: resumeFrom as never,
        });
      } catch (error) {
        this.logger.warn(
          `Could not resume the agent session of chat ${chatId}, starting a new one: ${String(error)}`,
        );
      }
    }
    return agent.createSession({ sessionId: chatId, sandboxSession });
  }

  /**
   * Parks the agent: its runtime stays in the sandbox, and the resume state
   * saved here lets the next message continue the same conversation.
   */
  private async park(
    chatId: string,
    session: HarnessAgentSession,
  ): Promise<void> {
    try {
      const resumeState = await session.detach();
      await this.db
        .update(chats)
        .set({ resumeState })
        .where(eq(chats.id, chatId));
    } catch (error) {
      this.logger.error(
        `Could not save the agent session of chat ${chatId}`,
        error,
      );
    }
  }

  private async loadMessages(chatId: string): Promise<UIMessage[]> {
    const rows = await this.db
      .select()
      .from(messages)
      .where(eq(messages.chatId, chatId))
      .orderBy(asc(messages.seq));
    return rows.map(({ id, role, parts, metadata }) => ({
      id,
      role,
      parts: parts as UIMessage['parts'],
      ...(metadata ? { metadata } : {}),
    }));
  }

  /** Inserts a message, or updates it when the agent extends it. */
  private async saveMessage(chatId: string, message: UIMessage): Promise<void> {
    const values = {
      parts: message.parts,
      metadata: message.metadata ?? null,
    };
    await this.db
      .insert(messages)
      .values({ id: message.id, chatId, role: message.role, ...values })
      .onConflictDoUpdate({
        target: messages.id,
        set: values,
        // Never let a message id from one chat overwrite another chat's.
        setWhere: eq(messages.chatId, chatId),
      });
  }

  /** Moves the chat to the top, and names it after its first message. */
  private async touchChat(chat: Chat, message: UIMessage): Promise<void> {
    const text = message.parts.find((part) => part.type === 'text')?.text;
    const title =
      chat.title === 'New chat' && message.role === 'user' && text
        ? text.trim().split('\n')[0].slice(0, 60)
        : chat.title;
    await this.db
      .update(chats)
      .set({ title: title || chat.title, updatedAt: new Date() })
      .where(eq(chats.id, chat.id));
  }
}

/** Why a turn was stopped, kept in the reply's metadata for the UI. */
export type StopReason = 'user' | 'shutdown';

/** A turn in progress. `ended` resolves once its reply is saved. */
type RunningTurn = { abort: AbortController; ended: Promise<void> };

/** Upserts a message into a list by id, keeping its position. */
function upsert(list: UIMessage[], message: UIMessage): UIMessage[] {
  const index = list.findIndex((m) => m.id === message.id);
  if (index === -1) return [...list, message];
  return list.map((m, i) => (i === index ? message : m));
}
