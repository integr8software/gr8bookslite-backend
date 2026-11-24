import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { VehicleTypeStatus } from '#gr8neo/prisma/books';

export class UpdateVehicleTypeStatusDto {
  @ApiProperty({ enum: VehicleTypeStatus })
  @IsEnum(VehicleTypeStatus)
  status!: VehicleTypeStatus;
}
