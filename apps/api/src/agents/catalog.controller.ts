import { Controller, Get } from '@nestjs/common';
import { listHarnesses } from './catalog.js';

@Controller('catalog')
export class CatalogController {
  /** The agents a chat can use and their models, for the pickers. */
  @Get()
  list() {
    return listHarnesses();
  }
}
