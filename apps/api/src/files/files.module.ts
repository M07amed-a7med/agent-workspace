import { Module } from '@nestjs/common';
import { SandboxModule } from '../sandbox/sandbox.module.js';
import { FilesController } from './files.controller.js';
import { FilesService } from './files.service.js';

@Module({
  imports: [SandboxModule],
  controllers: [FilesController],
  providers: [FilesService],
})
export class FilesModule {}
