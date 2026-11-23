import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { emptyStringToUndefined, normalizeCode, trimString } from '../../../../common/utils/dto-transform.util';
import { PcfRfCountSheetFundTypes } from '../../../cash-disbursement/pcf-rf-count-sheet/dto/create-pcf-rf-count-sheet.dto';
import type { PcfRfCountSheetFundType } from '../../../cash-disbursement/pcf-rf-count-sheet/dto/create-pcf-rf-count-sheet.dto';

export class CreatePcfRfFundDto {
  @ApiProperty({ enum: PcfRfCountSheetFundTypes })
  @IsIn(PcfRfCountSheetFundTypes, { message: 'Select Petty Cash or Revolving Fund.' })
  fundType!: PcfRfCountSheetFundType;

  @ApiProperty({ maxLength: 50, example: 'PCF-001' })
  @Transform(({ value }) => normalizeCode(value))
  @IsString()
  @IsNotEmpty({ message: 'Enter a Fund Code.' })
  @MaxLength(50)
  fundCode!: string;

  @ApiProperty({ maxLength: 150, example: 'Petty Cash Fund - Head Office' })
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty({ message: 'Enter a Fund Name.' })
  @MaxLength(150)
  fundName!: string;

  @ApiPropertyOptional({ description: 'Custodian employee party ID', example: '12' })
  @IsOptional()
  @Transform(({ value }) => emptyStringToUndefined(value))
  @IsString()
  custodianPartyId?: string;

  @ApiProperty({ description: 'Authorized (imprest) fund amount', example: 5000 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  authorizedAmount!: number;

  @ApiPropertyOptional({ maxLength: 150, example: 'Head Office' })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(150)
  location?: string;

  @ApiPropertyOptional({ description: 'Branch Unit ID', example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  branchUnitId?: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MaxLength(500)
  remarks?: string;
}
