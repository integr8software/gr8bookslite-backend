import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { QueryGeneratorService, type QueryGeneratorFilters } from './query-generator.service';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Query Generator')
@Controller({ path: 'others/query-generator', version: '1' })
export class QueryGeneratorController {
  constructor(private readonly service: QueryGeneratorService) {}

  @Get('options')
  options(@CurrentUser() user: AuthUser) {
    return this.service.options(user);
  }

  @Post('generate')
  generate(@CurrentUser() user: AuthUser, @Body() filters: QueryGeneratorFilters) {
    return this.service.generate(user, filters);
  }
}
