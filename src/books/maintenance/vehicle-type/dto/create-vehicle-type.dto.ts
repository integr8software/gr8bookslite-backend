import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { VehicleTypeStatus } from '#gr8neo/prisma/books';

export class CreateVehicleTypeDto {
  @ApiProperty({ maxLength: 50, example: 'VAN' }) @IsString() @IsNotEmpty() @MaxLength(50) code!: string;
  @ApiProperty({ maxLength: 150, example: 'Delivery Van' }) @IsString() @IsNotEmpty() @MaxLength(150) name!: string;
  @ApiPropertyOptional({ maxLength: 500 }) @IsOptional() @IsString() @MaxLength(500) description?: string;
  @ApiPropertyOptional({ enum: VehicleTypeStatus, default: VehicleTypeStatus.ACTIVE })
  @IsOptional()
  @IsEnum(VehicleTypeStatus)
  status?: VehicleTypeStatus;
}
