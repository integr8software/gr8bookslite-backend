import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsObject, IsPositive } from 'class-validator';

export class SaveCustomizedReportLayoutDto {
  @ApiProperty({ example: 1, description: 'Branch where this report layout applies.' })
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  branchUnitId!: number;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    description: 'Structured report layout configuration. This is stored as JSONB, not executable HTML.',
    example: { pageSetup: { format: 'A4', orientation: 'portrait' }, fields: [], lines: [], tableSetup: {} },
  })
  @IsObject()
  layout!: Record<string, unknown>;
}
