import { Controller, Get, Param, Query } from '@nestjs/common';
import { z } from 'zod';
import { chatIdSchema } from '../chats/chats.schemas.js';
import { FilesService } from './files.service.js';

/** The file browser: read-only, and only inside the project folder. */
@Controller('chats/:id/files')
export class FilesController {
  constructor(private readonly files: FilesService) {}

  /** Every file and folder of the project in the chat's sandbox. */
  @Get()
  list(@Param('id', { schema: chatIdSchema }) chatId: string) {
    return this.files.list(chatId);
  }

  /** One file's text. `path` is relative to the project: src/App.tsx. */
  @Get('content')
  read(
    @Param('id', { schema: chatIdSchema }) chatId: string,
    @Query('path', { schema: z.string().min(1).max(1_000) }) path: string,
  ) {
    return this.files.read(chatId, path);
  }
}
