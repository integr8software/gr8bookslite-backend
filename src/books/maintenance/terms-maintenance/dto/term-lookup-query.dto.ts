import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { TermDateMode, TermType } from '#gr8neo/prisma/books';

export class TermLookupQueryDto {
  @ApiPropertyOptional({ description: 'Search term name', maxLength: 120, example: 'Net 30' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ enum: TermType, description: 'Term type filter', example: TermType.CREDIT })
  @IsOptional()
  @IsEnum(TermType)
  termType?: TermType;

  @ApiPropertyOptional({ enum: TermDateMode, description: 'Term date mode filter', example: TermDateMode.DAY })
  @IsOptional()
  @IsEnum(TermDateMode)
  dateMode?: TermDateMode;
}
