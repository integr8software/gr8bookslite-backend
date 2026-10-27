import { ApiPropertyOptional } from '@nestjs/swagger';
import { RequestForPaymentDetailDto } from './request-for-payment-detail.dto';

/** Copy From snapshots are resolved by the server and exposed only in responses. */
export class RequestForPaymentDetailResponseDto extends RequestForPaymentDetailDto {
  @ApiPropertyOptional({ description: 'Source transaction number captured when copied' })
  sourceTransactionNoSnapshot?: string | null;

  @ApiPropertyOptional({ description: 'Source party code captured when copied' })
  sourcePartyCodeSnapshot?: string | null;

  @ApiPropertyOptional({ description: 'Source party name captured when copied' })
  sourcePartyNameSnapshot?: string | null;

  @ApiPropertyOptional({ description: 'Source currency captured when copied' })
  sourceCurrencyCodeSnapshot?: string | null;

  @ApiPropertyOptional({ description: 'Source line amount captured when copied' })
  sourceAmountSnapshot?: number | null;
}
