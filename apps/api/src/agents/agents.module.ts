import { Module } from '@nestjs/common';
import { AgentsService } from './agents.service.js';
import { CatalogController } from './catalog.controller.js';

@Module({
  controllers: [CatalogController],
  providers: [AgentsService],
  exports: [AgentsService],
})
export class AgentsModule {}
