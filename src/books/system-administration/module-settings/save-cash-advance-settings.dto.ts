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

  @ApiPropertyOptional({ example: 7, description: 'Default number of calendar days from the CA Date when the employee has no Liquidation Term.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3650)
  defaultLiquidationDueDays?: number;

  @ApiPropertyOptional({ description: 'Allow selecting a different Liquidation Term from the employee default on a Cash Advance.' })
  @IsOptional()
  @IsBoolean()
  allowLiquidationTermOverride?: boolean;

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

  @ApiPropertyOptional({ description: 'Allow partial Cash Advance refunds across AR, CR and OR. Defaults to one receipt module.' })
  @IsOptional()
  @IsBoolean()
  allowMultipleRefundDestinations?: boolean;
}
