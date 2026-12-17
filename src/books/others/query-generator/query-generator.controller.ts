import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { QueryGeneratorService, type QueryGeneratorFilters } from './query-generator.service';
import { QueryGeneratorOptionsResponseDto, QueryGeneratorResultResponseDto } from './dto/query-generator-response.dto';

@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@ApiTags('Query Generator')
@Controller({ path: 'others/query-generator', version: '1' })
export class QueryGeneratorController {
  constructor(private readonly service: QueryGeneratorService) {}

  @Get('options')
  @ApiOperation({ summary: 'List available accounts, centers, and books for report filters' })
  @ApiOkResponse({ type: QueryGeneratorOptionsResponseDto })
  options(@CurrentUser() user: AuthUser) {
    return this.service.options(user);
  }

  @Post('generate')
  @ApiOperation({ summary: 'Generate a scoped journal query report' })
  @ApiCreatedResponse({ type: QueryGeneratorResultResponseDto })
  generate(@CurrentUser() user: AuthUser, @Body() filters: QueryGeneratorFilters) {
    return this.service.generate(user, filters);
  }
}
