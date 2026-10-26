import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { TermDateMode, TermStatus, TermType } from '#gr8neo/prisma/books';

export class CreateTermDto {
  @ApiProperty({ maxLength: 150 }) @IsString() @MaxLength(150) name!: string;
  @ApiPropertyOptional({ enum: TermType, default: TermType.CREDIT }) @IsOptional() @IsEnum(TermType) termType?: TermType;
  @ApiPropertyOptional({ maxLength: 500 }) @IsOptional() @IsString() @MaxLength(500) description?: string;
  @ApiProperty({ enum: TermDateMode }) @IsEnum(TermDateMode) dateMode!: TermDateMode;
  @ApiProperty({ minimum: 0 }) @IsInt() @Min(0) period!: number;
  @ApiPropertyOptional({ enum: ['PERCENTAGE', 'AMOUNT'], default: 'PERCENTAGE' })
  @IsOptional()
  @IsIn(['PERCENTAGE', 'AMOUNT'])
  downpaymentType?: 'PERCENTAGE' | 'AMOUNT';
  @ApiPropertyOptional({ minimum: 0, type: Number, description: 'Downpayment percentage or exact amount, based on downpaymentType.' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @ValidateIf((dto: CreateTermDto) => (dto.downpaymentType ?? 'PERCENTAGE') === 'PERCENTAGE')
  @Max(100)
  downpayment?: number;
  @ApiPropertyOptional({ enum: TermStatus }) @IsOptional() @IsEnum(TermStatus) status?: TermStatus;
}
