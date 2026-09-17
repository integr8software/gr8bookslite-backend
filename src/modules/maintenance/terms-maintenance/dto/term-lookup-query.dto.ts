import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { TermDateMode, TermType } from '@prisma/client';

export class TermLookupQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @IsEnum(TermType)
  termType?: TermType;

  @IsOptional()
  @IsEnum(TermDateMode)
  dateMode?: TermDateMode;
}
