import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsDateString, IsIn, IsNumber, IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';
import { CountCheckItemDto, CountDenominationItemDto, CountVoucherItemDto } from './count-sheet-detail.dto';

export class CreateCountSheetDto {
  @ApiPropertyOptional({ enum: ['PETTY_CASH', 'REVOLVING_FUND'], default: 'PETTY_CASH' })
  @IsOptional()
  @IsIn(['PETTY_CASH', 'REVOLVING_FUND'])
  fundType?: 'PETTY_CASH' | 'REVOLVING_FUND';
  @ApiPropertyOptional({ description: 'Branch Unit ID', example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  branchUnitId?: number;

  @ApiPropertyOptional({ description: 'Sheet number. Drafts use a temporary number; submission assigns the final number.', example: 'CSTMP-000001' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  sheetNo?: string;

  @ApiProperty({ description: 'Count Date', example: '2026-09-22' })
  @IsDateString()
  countDate: string;

  @ApiProperty({ description: 'Count Time', example: '2:00 PM' })
  @IsString()
  @MaxLength(30)
  countTime: string;

  @ApiPropertyOptional({ description: 'Petty Cash Fund ID', example: '1' })
  @IsOptional()
  @IsString()
  pettyCashFundId?: string;

  @ApiProperty({ description: 'Petty Cash Fund Name', example: 'Petty Cash Fund - Main' })
  @IsString()
  @MaxLength(150)
  pettyCashFundName: string;

  @ApiProperty({ description: 'Fund Code', example: 'PCF-001' })
  @IsString()
  @MaxLength(50)
  fundCode: string;

  @ApiProperty({ description: 'Custodian Name', example: 'Dandel Crusem' })
  @IsString()
  @MaxLength(150)
  custodianName: string;

  @ApiProperty({ description: 'Counted By', example: 'Accounting Department' })
  @IsString()
  @MaxLength(150)
  countedBy: string;

  @ApiProperty({ description: 'Location', example: 'Head Office' })
  @IsString()
  @MaxLength(150)
  location: string;

  @ApiPropertyOptional({ description: 'Remarks / Findings', example: 'For replenishment' })
  @IsOptional()
  @IsString()
  remarks?: string;

  @ApiPropertyOptional({ description: 'Authorized Fund Amount', example: 5000.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  authorizedFundAmount?: number;

  @ApiPropertyOptional({ description: 'Status', example: 'Draft' })
  @IsOptional()
  @IsString()
  status?: string;

  @ApiPropertyOptional({ description: 'Prepared By Name' })
  @IsOptional()
  @IsString()
  preparedByName?: string;

  @ApiPropertyOptional({ description: 'Prepared By Title' })
  @IsOptional()
  @IsString()
  preparedByTitle?: string;

  @ApiPropertyOptional({ description: 'Prepared At' })
  @IsOptional()
  @IsDateString()
  preparedAt?: string;

  @ApiPropertyOptional({ description: 'Witnessed By Name' })
  @IsOptional()
  @IsString()
  witnessedByName?: string;

  @ApiPropertyOptional({ description: 'Witnessed By Title' })
  @IsOptional()
  @IsString()
  witnessedByTitle?: string;

  @ApiPropertyOptional({ description: 'Witnessed At' })
  @IsOptional()
  @IsDateString()
  witnessedAt?: string;

  @ApiPropertyOptional({ description: 'Approved By Name' })
  @IsOptional()
  @IsString()
  approvedByName?: string;

  @ApiPropertyOptional({ description: 'Approved By Title' })
  @IsOptional()
  @IsString()
  approvedByTitle?: string;

  @ApiPropertyOptional({ description: 'Approved At' })
  @IsOptional()
  @IsDateString()
  approvedAt?: string;

  @ApiProperty({ type: [CountDenominationItemDto], description: 'Denominations counted' })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CountDenominationItemDto)
  denominations: CountDenominationItemDto[];

  @ApiProperty({ type: [CountCheckItemDto], description: 'Checks on hand' })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CountCheckItemDto)
  checks: CountCheckItemDto[];

  @ApiProperty({ type: [CountVoucherItemDto], description: 'Outstanding PCVs' })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CountVoucherItemDto)
  vouchers: CountVoucherItemDto[];
}
