import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { Redis } from 'ioredis';
import { createResumableStreamContext } from 'resumable-stream/ioredis';
import { getConfig } from '../config.js';

/**
 * Makes each turn's reply stream resumable, with Redis and the
 * `resumable-stream` library (the approach the AI SDK documents).
 *
 * The API process running a turn keeps the chunks it has sent in memory and
 * listens on a Redis channel named after the stream. A page that reloads
 * asks on that channel and gets everything sent so far, then the rest as it
 * comes. Redis also holds a small key per stream that says whether it is
 * still running, so the request can reach any API instance.
 */
@Injectable()
export class StreamsService implements OnApplicationShutdown {
  private readonly logger = new Logger(StreamsService.name);
  // A connection that subscribes to channels can't run other commands, so
  // publishing gets a connection of its own.
  private readonly publisher = new Redis(getConfig().REDIS_URL);
  private readonly subscriber = new Redis(getConfig().REDIS_URL);
  private readonly context = createResumableStreamContext({
    keyPrefix: 'agent-workspace',
    // Only serverless platforms need to be told to wait for the stream.
    waitUntil: null,
    publisher: this.publisher,
    subscriber: this.subscriber,
  });

  /**
   * Reads a turn's stream (Server-Sent Events text) to its end, keeping it
   * available to resume() meanwhile. Never throws: without Redis the turn
   * still runs to its end, it just can't be resumed.
   */
  async keep(streamId: string, stream: ReadableStream<string>): Promise<void> {
    try {
      await this.context.createNewResumableStream(streamId, () => stream);
    } catch (error) {
      this.logger.error(`Stream ${streamId} can't be resumed`, error);
      await stream.pipeTo(new WritableStream()).catch(() => undefined);
    }
  }

  /**
   * The stream from its start, followed live until it ends, or null when it
   * has already ended.
   */
  async resume(streamId: string): Promise<ReadableStream<string> | null> {
    try {
      return (await this.context.resumeExistingStream(streamId)) ?? null;
    } catch (error) {
      // Nobody answered within a second: the process running it is gone.
      this.logger.warn(`Could not resume stream ${streamId}: ${String(error)}`);
      return null;
    }
  }

  onApplicationShutdown() {
    this.publisher.disconnect();
    this.subscriber.disconnect();
  }
}
