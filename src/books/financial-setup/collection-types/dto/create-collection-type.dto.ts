import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { ChartAccountStatus } from '#gr8neo/prisma/books';

export class CreateCollectionTypeDto {
  @ApiPropertyOptional({ enum: ['COLLECTION'] })
  @IsOptional()
  @IsIn(['COLLECTION'], { message: 'Collection type must be Collection.' })
  type?: 'COLLECTION';

  @ApiProperty({ maxLength: 250 })
  @IsString()
  @MaxLength(250)
  defaultAccountName!: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({ enum: ChartAccountStatus })
  @IsOptional()
  @IsEnum(ChartAccountStatus)
  status?: ChartAccountStatus;

  @ApiProperty()
  @IsString()
  revenueCoaId!: string;
}
