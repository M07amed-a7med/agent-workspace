import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import {
  chatIdSchema,
  createChatSchema,
  updateChatSchema,
  type CreateChat,
  type UpdateChat,
} from './chats.schemas.js';
import { ChatsService } from './chats.service.js';

/** CRUD for chats: /api/chats and /api/chats/:id. */
@Controller('chats')
export class ChatsController {
  constructor(private readonly chats: ChatsService) {}

  @Get()
  list() {
    return this.chats.list();
  }

  @Post()
  create(@Body({ schema: createChatSchema }) body: CreateChat) {
    return this.chats.create(body);
  }

  @Get(':id')
  get(@Param('id', { schema: chatIdSchema }) id: string) {
    return this.chats.get(id);
  }

  @Patch(':id')
  update(
    @Param('id', { schema: chatIdSchema }) id: string,
    @Body({ schema: updateChatSchema }) body: UpdateChat,
  ) {
    return this.chats.update(id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', { schema: chatIdSchema }) id: string) {
    return this.chats.remove(id);
  }
}
