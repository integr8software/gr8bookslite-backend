import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsDateString, IsEnum, IsNumber, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator';
import { PettyCashReplenishmentStatus } from '#gr8neo/prisma/books';
import { PettyCashReplenishmentDetailDto } from './petty-cash-replenishment-detail.dto';

export class CreatePettyCashReplenishmentDto {
  @ApiPropertyOptional({ description: 'Branch Unit ID', example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  branchUnitId?: number;

  @ApiPropertyOptional({ description: 'Transaction Number', example: 'PCR-2026-000001' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  transactionNo?: string;

  @ApiProperty({ description: 'Document Date', example: '2026-05-21' })
  @IsDateString()
  documentDate: string;

  @ApiPropertyOptional({ description: 'Party ID (Custodian / Employee)', example: '1' })
  @IsOptional()
  @IsString()
  partyId?: string;

  @ApiPropertyOptional({ description: 'Fund this replenishment restores (required on submission). Its custodian becomes the party.', example: '1' })
  @IsOptional()
  @IsString()
  fundId?: string;

  @ApiPropertyOptional({ description: 'Party Code', example: 'EMP-001' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  partyCode?: string;

  @ApiPropertyOptional({ description: 'Party Name (Custodian)', example: 'John Doe' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  partyName?: string;

  @ApiPropertyOptional({ description: 'Responsibility Center ID', example: '1' })
  @IsOptional()
  @IsString()
  responsibilityCenterId?: string;

  @ApiPropertyOptional({ description: 'Responsibility Center Code', example: 'RC-001' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  responsibilityCenterCode?: string;

  @ApiPropertyOptional({ description: 'Responsibility Center Name', example: 'Operations' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  responsibilityCenter?: string;

  @ApiPropertyOptional({ description: 'Project ID', example: '1' })
  @IsOptional()
  @IsString()
  projectId?: string;

  @ApiPropertyOptional({ description: 'Currency code', default: 'PHP', example: 'PHP' })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  currencyCode?: string;

  @ApiPropertyOptional({ description: 'Currency alias', default: 'PHP', example: 'PHP' })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  currency?: string;

  @ApiPropertyOptional({ description: 'Exchange Rate', default: 1.0, example: 1.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  exchangeRate?: number;

  @ApiPropertyOptional({ description: 'Replenishment amount (sum of cash released from linked PCVs)', default: 0, example: 5000.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  amount?: number;

  @ApiPropertyOptional({ description: 'Remarks', example: 'Petty cash replenishment request' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string;

  @ApiPropertyOptional({ description: 'Initial Status', enum: PettyCashReplenishmentStatus, default: PettyCashReplenishmentStatus.DRAFT })
  @IsOptional()
  @IsEnum(PettyCashReplenishmentStatus)
  status?: PettyCashReplenishmentStatus;

  @ApiPropertyOptional({ description: 'Petty Cash Replenishment Details', type: () => [PettyCashReplenishmentDetailDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PettyCashReplenishmentDetailDto)
  details?: PettyCashReplenishmentDetailDto[];
}
