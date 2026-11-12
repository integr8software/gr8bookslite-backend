import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNumber, IsOptional, IsString, MaxLength, Min, ValidateIf } from 'class-validator';

export class SaveCashAdvanceTypeDto {
  @ApiProperty({ maxLength: 150 })
  @IsString()
  @MaxLength(150)
  name!: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_object, value) => value != null)
  @IsString()
  liquidationTermId?: string | null;

  @ApiPropertyOptional({ nullable: true, type: Number })
  @ValidateIf((_object, value) => value != null)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  limit?: number | null;
}

export class SetCashAdvanceTypeStatusDto {
  @ApiProperty({ enum: ['ACTIVE', 'INACTIVE'] })
  @IsIn(['ACTIVE', 'INACTIVE'])
  status!: 'ACTIVE' | 'INACTIVE';
}
