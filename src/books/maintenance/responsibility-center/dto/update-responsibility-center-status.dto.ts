import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { ResponsibilityCenterStatus } from '#gr8neo/prisma/books';

export class UpdateResponsibilityCenterStatusDto {
  @ApiProperty({ enum: ResponsibilityCenterStatus })
  @IsEnum(ResponsibilityCenterStatus)
  status!: ResponsibilityCenterStatus;
}
