import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class RequestForPaymentDetailDto {
  @ApiPropertyOptional({ example: '1' })
  @IsOptional()
  @IsString()
  id?: string;

  @ApiPropertyOptional({ example: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  lineNumber?: number;

  @ApiPropertyOptional({ example: '2026-09-14' })
  @IsOptional()
  @IsDateString()
  date?: string;

  @ApiPropertyOptional({ example: 'PO', maxLength: 40 })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  refType?: string;

  @ApiPropertyOptional({ example: 'PO-2026-0001', maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  refNumber?: string;

  @ApiPropertyOptional({ enum: ['PO', 'APV'], description: 'Copied source module' })
  @IsOptional()
  @IsIn(['PO', 'APV'])
  sourceModule?: 'PO' | 'APV';

  @ApiPropertyOptional({ example: '42', description: 'Source document primary key' })
  @IsOptional()
  @IsString()
  sourceRecordId?: string;

  @ApiPropertyOptional({ example: '81', description: 'Source line primary key' })
  @IsOptional()
  @IsString()
  sourceDetailId?: string;

  @ApiPropertyOptional({ example: 'Office equipment purchase', maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  particulars?: string;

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

  @ApiPropertyOptional({ example: 12500, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  amount?: number;

  @ApiPropertyOptional({ enum: ['Inclusive', 'Top Up', 'None'], default: 'None' })
  @IsOptional()
  @IsIn(['Inclusive', 'Top Up', 'None'])
  atcTreatment?: 'Inclusive' | 'Top Up' | 'None';

  @ApiPropertyOptional({ example: 2, minimum: 0, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  atcPercent?: number;

  @ApiPropertyOptional({ example: 250, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  atcAmount?: number;

  @ApiPropertyOptional({ example: 12500, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  grossAmount?: number;

  @ApiPropertyOptional({ example: 12250, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  totalAmount?: number;

  @ApiPropertyOptional({ example: 'Urgent request', maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string;
}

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
