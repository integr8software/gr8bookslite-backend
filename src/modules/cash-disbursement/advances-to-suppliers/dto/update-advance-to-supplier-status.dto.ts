import { ApiProperty } from '@nestjs/swagger';
import { AdvancesToSuppliers } from '@prisma/client';
import { IsEnum, IsNotEmpty } from 'class-validator';

export class UpdateAdvanceToSupplierStatusDto {
  @ApiProperty({ enum: AdvancesToSuppliers, example: AdvancesToSuppliers.FOR_APPROVAL })
  @IsEnum(AdvancesToSuppliers)
  @IsNotEmpty()
  status: AdvancesToSuppliers;
}
