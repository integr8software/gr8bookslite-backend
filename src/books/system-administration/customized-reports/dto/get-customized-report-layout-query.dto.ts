import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsPositive } from 'class-validator';

export class GetCustomizedReportLayoutQueryDto {
  @ApiPropertyOptional({ example: 1, description: 'Optional branch used to select the layout.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  branchUnitId?: number;
}
