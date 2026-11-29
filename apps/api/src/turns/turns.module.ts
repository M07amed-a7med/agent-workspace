import { Module } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module.js';
import { SandboxModule } from '../sandbox/sandbox.module.js';
import { StreamsModule } from '../streams/streams.module.js';
import { TurnsController } from './turns.controller.js';
import { TurnsService } from './turns.service.js';

@Module({
  imports: [AgentsModule, SandboxModule, StreamsModule],
  controllers: [TurnsController],
  providers: [TurnsService],
})
export class TurnsModule {}
