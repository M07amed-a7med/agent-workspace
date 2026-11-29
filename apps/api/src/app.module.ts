import { Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { APP_PIPE } from '@nestjs/core';
import { ChatsModule } from './chats/chats.module.js';
import { DatabaseModule } from './database/database.js';
import { FilesModule } from './files/files.module.js';
import { HealthController } from './health.controller.js';
import { TurnsModule } from './turns/turns.module.js';

@Module({
  imports: [DatabaseModule, ChatsModule, TurnsModule, FilesModule],
  controllers: [HealthController],
  providers: [
    // Validates every parameter that declares a Zod schema (see chats.schemas.ts).
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
  ],
})
export class AppModule {}
