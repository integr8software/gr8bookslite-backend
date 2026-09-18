import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { TermDateMode, TermStatus, TermType } from '@prisma/client';

export class CreateTermDto {
  @ApiProperty({ maxLength: 150 }) @IsString() @MaxLength(150) name!: string;
  @ApiPropertyOptional({ enum: TermType, default: TermType.CREDIT }) @IsOptional() @IsEnum(TermType) termType?: TermType;
  @ApiPropertyOptional({ maxLength: 500 }) @IsOptional() @IsString() @MaxLength(500) description?: string;
  @ApiProperty({ enum: TermDateMode }) @IsEnum(TermDateMode) dateMode!: TermDateMode;
  @ApiProperty({ minimum: 0 }) @IsInt() @Min(0) period!: number;
  @ApiPropertyOptional({ minimum: 0, maximum: 100, type: Number, description: 'Downpayment percentage.' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  downpayment?: number;
  @ApiPropertyOptional({ enum: TermStatus }) @IsOptional() @IsEnum(TermStatus) status?: TermStatus;
}
