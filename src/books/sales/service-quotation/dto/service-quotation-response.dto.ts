import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/**
 * Service quotation as returned to the UI. Saved form values (lines, terms, remarks)
 * are spread onto this object, so extra properties beyond the documented ones are expected.
 */
export class ServiceQuotationDto {
  @ApiProperty({ example: '1' })
  id!: string;

  @ApiProperty({ example: 'SQS-000001' })
  transNo!: string;

  @ApiProperty({ description: 'Customer name' })
  partyName!: string;

  @ApiProperty({ description: 'Quotation date', format: 'date', example: '2026-11-19' })
  prDate!: string;

  @ApiProperty({ example: 'For Approval', description: 'Draft, For Approval, Approved, or Disapproved' })
  status!: string;

  @ApiProperty({ description: 'Gross amount', example: 1500 })
  amount!: number;

  @ApiPropertyOptional({ nullable: true, format: 'date-time' })
  approvedAt!: string | null;

  @ApiPropertyOptional({ nullable: true })
  temporaryId!: string | null;

  @ApiProperty()
  branchUnitId!: number;
}

export class ServiceQuotationListResponseDto {
  @ApiProperty({ type: [ServiceQuotationDto] })
  quotations!: ServiceQuotationDto[];
}

export class ServiceQuotationContainerResponseDto {
  @ApiProperty({ type: ServiceQuotationDto })
  quotation!: ServiceQuotationDto;
}

export class SaveServiceQuotationResponseDto extends ServiceQuotationContainerResponseDto {
  @ApiProperty({ example: 'Service quotation created.' })
  message!: string;
}

export class ServiceQuotationMessageResponseDto {
  @ApiProperty({ example: 'Service quotation deleted.' })
  message!: string;
}
