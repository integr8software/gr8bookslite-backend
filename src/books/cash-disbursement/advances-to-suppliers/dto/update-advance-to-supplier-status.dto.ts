import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AdvancesToSuppliers } from '@prisma/client';
import { IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class UpdateAdvanceToSupplierStatusDto {
  @ApiProperty({ enum: AdvancesToSuppliers, example: AdvancesToSuppliers.FOR_APPROVAL })
  @IsEnum(AdvancesToSuppliers)
  @IsNotEmpty()
  status: AdvancesToSuppliers;

  @ApiPropertyOptional({ description: 'Reason for status transition' })
  @IsOptional()
  @IsString()
  reason?: string;
}
