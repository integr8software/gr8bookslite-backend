import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../../common/decorators/public.decorator';
import { ReferenceService } from './reference.service';

@ApiTags('Reference')
@Public()
@SkipThrottle()
@Controller({ path: 'reference', version: '1' })
export class ReferenceController {
  constructor(private readonly referenceService: ReferenceService) {}

  @Get('countries')
  @ApiOperation({ summary: 'List reference countries' })
  @ApiOkResponse({ description: 'Countries listed.' })
  listCountries() {
    return this.referenceService.listCountries();
  }

  @Get('currencies')
  @ApiOperation({ summary: 'List reference currencies' })
  @ApiOkResponse({ description: 'Currencies listed.' })
  listCurrencies() {
    return this.referenceService.listCurrencies();
  }
}
