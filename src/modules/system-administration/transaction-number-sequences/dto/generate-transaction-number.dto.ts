import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';

export class GenerateTransactionNumberDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  branchUnitId!: number;
}
