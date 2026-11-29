import { Controller, Get, Param } from '@nestjs/common';
import { chatIdSchema } from '../chats/chats.schemas.js';
import { SandboxService } from './sandbox.service.js';

@Controller('chats/:id')
export class SandboxController {
  constructor(private readonly sandboxes: SandboxService) {}

  /** The URL of the chat's running app, for the live preview. */
  @Get('preview')
  preview(@Param('id', { schema: chatIdSchema }) chatId: string) {
    return this.sandboxes.preview(chatId);
  }
}
