import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsNotEmpty, IsOptional, IsPositive, IsString } from 'class-validator';

export class PreviewCustomizedReportDto {
  @ApiProperty({ example: '294', description: 'Purchase Request ID.' })
  @Type(() => Number)
  @IsString()
  @IsNotEmpty()
  purchaseRequestId!: string;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @IsInt()
  @IsPositive()
  branchUnitId?: number;
}
