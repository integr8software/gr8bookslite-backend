import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class RecordResponsibilityCenterUploadDto {
  @ApiProperty({ example: 'responsibility-centers.csv' })
  @IsString()
  @MaxLength(255)
  fileName: string;

  @ApiProperty({ enum: ['all-rows', 'all-valid', 'selected-valid'] })
  @IsIn(['all-rows', 'all-valid', 'selected-valid'])
  mode: 'all-rows' | 'all-valid' | 'selected-valid';

  @ApiProperty({ minimum: 1, maximum: 5000 })
  @IsInt()
  @Min(1)
  @Max(5000)
  attemptedCount: number;

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(5000)
  @IsString({ each: true })
  centerIds: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  failureReason?: string;
}
