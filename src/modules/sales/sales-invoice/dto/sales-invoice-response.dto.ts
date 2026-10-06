import { ApiProperty } from '@nestjs/swagger';
import { SalesApprovalHistoryResponseDto, SalesAuditTrailResponseDto } from '../../dto/sales-transaction-history-response.dto';

export class SalesInvoiceRecordResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  transactionNo!: string;

  @ApiProperty()
  customerName!: string;

  @ApiProperty({ format: 'date-time' })
  invoiceDate!: string;

  @ApiProperty({ format: 'date-time' })
  dueDate!: string;

  @ApiProperty()
  grossAmount!: number;

  @ApiProperty()
  status!: string;

  @ApiProperty({ type: 'object', additionalProperties: true })
  formValues!: Record<string, unknown>;

  @ApiProperty({ type: 'array', items: { type: 'object', additionalProperties: true } })
  attachments!: Record<string, unknown>[];
}

export class SalesInvoiceListResponseDto {
  @ApiProperty({ type: [SalesInvoiceRecordResponseDto] })
  invoices!: SalesInvoiceRecordResponseDto[];
}

export class SalesInvoiceContainerResponseDto {
  @ApiProperty({ type: SalesInvoiceRecordResponseDto })
  invoice!: SalesInvoiceRecordResponseDto;
}

export class SaveSalesInvoiceResponseDto extends SalesInvoiceContainerResponseDto {
  @ApiProperty()
  message!: string;
}

export { SalesApprovalHistoryResponseDto as SalesInvoiceHistoryResponseDto, SalesAuditTrailResponseDto as SalesInvoiceAuditTrailResponseDto };
