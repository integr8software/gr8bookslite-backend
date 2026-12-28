import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { RequestForPaymentStatus } from '#gr8neo/prisma/books';
import { Type } from 'class-transformer';
import { IsArray, IsDateString, IsEnum, IsNumber, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator';
import { RequestForPaymentDetailDto } from './request-for-payment-detail.dto';
import { RequestForPaymentScheduleDto } from './request-for-payment-schedule.dto';

export class CreateRequestForPaymentDto {
  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  branchUnitId?: number;

  @ApiPropertyOptional({ example: 'RFP-2026-000001', maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  transactionNo?: string;

  @ApiProperty({ example: '2026-09-14' })
  @IsDateString()
  documentDate: string;

  @ApiProperty({
    description: 'Date Needed as an ISO date and time. A date-only value means 00:00 Asia/Manila on that day.',
    example: '2026-09-21T09:00:00.000Z',
  })
  @IsDateString()
  dateNeeded: string;

  @ApiPropertyOptional({ example: '1' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  partyId?: string;

  @ApiPropertyOptional({ example: 'SUP-001', maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  partyCode?: string;

  @ApiPropertyOptional({ example: 'Acme Supplies', maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  partyName?: string;

  @ApiPropertyOptional({ example: '1' })
  @IsOptional()
  @IsString()
  termId?: string;

  @ApiPropertyOptional({ example: 'Net 30', maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  termName?: string;

  @ApiPropertyOptional({ example: '1' })
  @IsOptional()
  @IsString()
  paymentTypeId?: string;

  @ApiPropertyOptional({ example: 'Check Payment', maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  paymentTypeName?: string;

  @ApiPropertyOptional({ description: 'Scheduled checks. Kept only for a Payment Method of type Check.', type: () => [RequestForPaymentScheduleDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RequestForPaymentScheduleDto)
  paymentSchedules?: RequestForPaymentScheduleDto[];

  @ApiPropertyOptional({ example: '1' })
  @IsOptional()
  @IsString()
  bankId?: string;

  @ApiPropertyOptional({ example: '001150002717', maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  bankAccountNo?: string;

  @ApiPropertyOptional({ example: 'BDO', maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  bankName?: string;

  @ApiPropertyOptional({ example: 'BPI', maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  toBank?: string;

  @ApiPropertyOptional({ example: '2390119283', maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  toAccountNo?: string;

  @ApiPropertyOptional({ example: '1' })
  @IsOptional()
  @IsString()
  responsibilityCenterId?: string;

  @ApiPropertyOptional({ example: 'RC-OPS', maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  responsibilityCenterCode?: string;

  @ApiPropertyOptional({ example: 'Operations', maxLength: 150 })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  responsibilityCenter?: string;

  @ApiPropertyOptional({ example: 'PRJ-001', maxLength: 80 })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  projectCode?: string;

  @ApiPropertyOptional({ example: '1' })
  @IsOptional()
  @IsString()
  projectId?: string;

  @ApiPropertyOptional({ example: 'Office Expansion', maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  projectName?: string;

  @ApiPropertyOptional({ default: 'PHP', example: 'PHP', maxLength: 10 })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  currencyCode?: string;

  @ApiPropertyOptional({ default: 1, example: 1, minimum: 0.000001 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  exchangeRate?: number;

  @ApiPropertyOptional({ example: 'Payment for approved purchase', maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string;

  @ApiPropertyOptional({ enum: RequestForPaymentStatus, default: RequestForPaymentStatus.DRAFT })
  @IsOptional()
  @IsEnum(RequestForPaymentStatus)
  status?: RequestForPaymentStatus;

  @ApiPropertyOptional({ type: () => [RequestForPaymentDetailDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RequestForPaymentDetailDto)
  details?: RequestForPaymentDetailDto[];
}
