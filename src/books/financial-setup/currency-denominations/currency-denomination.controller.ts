import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiProperty, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { CurrencyDenominationService } from './currency-denomination.service';

export class CurrencyDenominationDto {
  @ApiProperty() id!: number;
  @ApiProperty() countryCode!: string;
  @ApiProperty() currencyCode!: string;
  @ApiProperty() value!: number;
  @ApiProperty({ enum: ['BILL', 'COIN'] }) kind!: 'BILL' | 'COIN';
  @ApiProperty() label!: string;
  @ApiProperty() sortOrder!: number;
}

export class CurrencyDenominationListDto {
  @ApiProperty() currencyCode!: string;
  @ApiProperty({ type: () => CurrencyDenominationDto, isArray: true }) denominations!: CurrencyDenominationDto[];
}

@ApiTags('Currency Denominations')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller({ path: 'financial-setup/currency-denominations', version: '1' })
export class CurrencyDenominationController {
  constructor(private readonly service: CurrencyDenominationService) {}

  @Get()
  @ApiOperation({ summary: 'List active cash denominations for a currency (defaults to the company base currency)' })
  @ApiQuery({ name: 'currencyCode', required: false, type: String })
  @ApiOkResponse({ type: CurrencyDenominationListDto })
  list(@CurrentUser() user: AuthUser, @Query('currencyCode') currencyCode?: string) {
    return this.service.list(user, currencyCode);
  }
}
