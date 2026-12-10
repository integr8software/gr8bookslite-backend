import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsNumber, Min, ValidateIf } from 'class-validator';

export class SaveEmployeeCashAdvanceLimitDto {
  @ApiPropertyOptional({ nullable: true, type: Number })
  @ValidateIf((_object, value) => value != null)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  limit!: number | null;
}
