import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, Max, Min } from 'class-validator';

export class SaveCashAdvanceSettingsDto {
  @ApiPropertyOptional({ description: 'Branch override; omit for the company default.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  branchUnitId?: number;

  @ApiProperty({ example: 24 })
  @IsInt()
  @Min(1)
  @Max(8760)
  dueOffset: number;

  @ApiProperty({ enum: ['HOURS', 'DAYS'] })
  @IsIn(['HOURS', 'DAYS'])
  dueOffsetUnit: 'HOURS' | 'DAYS';

  @ApiPropertyOptional({ nullable: true, example: 5000 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  defaultLimit?: number | null;

  @ApiProperty()
  @IsBoolean()
  allowPartyLimitOverride: boolean;

  @ApiProperty()
  @IsBoolean()
  allowConcurrentRequests: boolean;
}
