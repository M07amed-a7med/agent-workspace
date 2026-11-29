import { Controller, Get } from '@nestjs/common';

/** Liveness check used by the web app and by humans: GET /api/health. */
@Controller('health')
export class HealthController {
  @Get()
  check(): { status: 'ok' } {
    return { status: 'ok' };
  }
}
