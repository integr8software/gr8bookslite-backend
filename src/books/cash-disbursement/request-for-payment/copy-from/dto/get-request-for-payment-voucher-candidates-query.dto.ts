import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { toOptionalInt } from '../../../../../common/utils/dto-transform.util';
import { RequestForPaymentVoucherTypes, type RequestForPaymentVoucherType } from '../../utils/request-for-payment-voucher-rules.util';

export class GetRequestForPaymentVoucherCandidatesQueryDto {
  @ApiProperty({ description: 'Voucher that will pay the request', enum: RequestForPaymentVoucherTypes, example: 'CV' })
  @IsIn(RequestForPaymentVoucherTypes)
  voucherType: RequestForPaymentVoucherType;

  @ApiPropertyOptional({ description: 'Search across RFP number, payee, payment method or remarks', maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ description: 'Branch unit ID filter', minimum: 1, example: 1 })
  @IsOptional()
  @Transform(({ value }) => toOptionalInt(value))
  @IsInt()
  @Min(1)
  branchUnitId?: number;

  @ApiPropertyOptional({ description: 'Payee (party) ID filter', maxLength: 40, example: '1' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  partyId?: string;

  @ApiPropertyOptional({ description: 'Request for Payment ID, to load one request (process flow hand-off)', maxLength: 40, example: '12' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  requestForPaymentId?: string;

  @ApiPropertyOptional({ description: 'Voucher being edited; its own allocations stay available to it', maxLength: 40 })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  currentTargetId?: string;

  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Transform(({ value }) => toOptionalInt(value))
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 200, default: 50 })
  @IsOptional()
  @Transform(({ value }) => toOptionalInt(value))
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}
