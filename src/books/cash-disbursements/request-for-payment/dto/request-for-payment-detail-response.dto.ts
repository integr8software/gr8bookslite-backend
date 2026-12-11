import { ApiPropertyOptional } from '@nestjs/swagger';
import { RequestForPaymentDetailDto } from './request-for-payment-detail.dto';

/** Copy From snapshots are resolved by the server and exposed only in responses. */
export class RequestForPaymentDetailResponseDto extends RequestForPaymentDetailDto {
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Copied Purchase Order (header of purchaseOrderEntryId)' })
  purchaseOrderId?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Copied Accounts Payable Voucher (header of accountsPayableVoucherDetailId)' })
  accountsPayableVoucherId?: string | null;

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

  @ApiPropertyOptional({ description: 'Expense account code resolved from the Disbursement Type' })
  accountCode?: string | null;

  @ApiPropertyOptional({ description: 'Expense account title resolved from the Disbursement Type' })
  accountTitle?: string | null;

  @ApiPropertyOptional({ description: 'EWT rate read from the Tax catalog' })
  atcPercent?: number;

  @ApiPropertyOptional({ description: 'VAT rate read from the Tax catalog' })
  vatPercent?: number;

  @ApiPropertyOptional({ description: 'Server-calculated VAT amount' })
  vatAmount?: number;

  @ApiPropertyOptional({ description: 'Server-calculated net of VAT amount' })
  netOfVatAmount?: number;

  @ApiPropertyOptional({ description: 'Net payable amount of the line not yet taken by vouchers' })
  availableAmount?: number;
}
