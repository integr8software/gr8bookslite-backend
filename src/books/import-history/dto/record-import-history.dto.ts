import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class RecordImportHistoryDto {
  @IsString()
  @MaxLength(255)
  fileName: string;

  @IsIn(['all-rows', 'all-valid', 'selected-valid'])
  mode: 'all-rows' | 'all-valid' | 'selected-valid';

  @IsInt()
  @Min(1)
  @Max(5000)
  attemptedCount: number;

  @IsArray()
  @ArrayMaxSize(5000)
  @IsString({ each: true })
  @MaxLength(150, { each: true })
  records: string[];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  failureReason?: string;
}
