import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsObject, IsPositive } from 'class-validator';

export class SaveCustomizedReportLayoutDto {
  @ApiProperty({ example: 1, description: 'Branch where this report layout applies.' })
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  branchUnitId!: number;

  /** Structured report layout configuration stored as JSONB, not executable HTML. */
  @ApiProperty()
  @IsObject()
  layout!: Record<string, unknown>;
}
