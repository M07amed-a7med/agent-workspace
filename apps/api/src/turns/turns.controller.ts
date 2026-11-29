import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import type { UIMessage } from 'ai';
import { chatIdSchema } from '../chats/chats.schemas.js';
import { sendMessageSchema, type SendMessage } from './turns.schemas.js';
import { TurnsService } from './turns.service.js';

@Controller('chats')
export class TurnsController {
  constructor(private readonly turns: TurnsService) {}

  /**
   * Sends a message to the chat's agent. Returns a web Response whose body is
   * the reply as a stream of UI message chunks (Server-Sent Events); Nest
   * forwards it to the browser as it is produced.
   */
  @Post(':id/messages')
  send(
    @Param('id', { schema: chatIdSchema }) chatId: string,
    @Body({ schema: sendMessageSchema }) body: SendMessage,
  ): Promise<Response> {
    return this.turns.start(chatId, body.message as UIMessage);
  }

  /**
   * Stops the turn in progress; the reply so far is kept. Also 204 when no
   * turn is running, so a double click is harmless.
   */
  @Post(':id/stop')
  @HttpCode(204)
  stop(@Param('id', { schema: chatIdSchema }) chatId: string): void {
    this.turns.stop(chatId);
  }

  /**
   * The reply being written now, replayed from its start and then followed
   * live: what the chat page calls when it opens. 204 when no turn is running.
   */
  @Get(':id/stream')
  resume(
    @Param('id', { schema: chatIdSchema }) chatId: string,
  ): Promise<Response> {
    return this.turns.resume(chatId);
  }
}
