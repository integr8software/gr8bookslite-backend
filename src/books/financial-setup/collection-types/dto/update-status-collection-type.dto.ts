import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { ChartAccountStatus } from '#gr8neo/prisma/books';

export class UpdateStatusCollectionTypeDto {
  @ApiProperty({ enum: ChartAccountStatus })
  @IsEnum(ChartAccountStatus)
  status!: ChartAccountStatus;
}
