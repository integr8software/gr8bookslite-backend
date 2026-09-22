import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsNotEmpty, IsOptional, IsPositive, IsString } from 'class-validator';

export class PreviewCustomizedReportDto {
  @ApiPropertyOptional({ example: '294', description: 'Purchase Request ID. Required when moduleCode is PR.' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  purchaseRequestId?: string;

  @ApiPropertyOptional({ example: '315', description: 'Purchase Order ID. Required when moduleCode is PO.' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  purchaseOrderId?: string;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @IsInt()
  @IsPositive()
  branchUnitId?: number;
}
