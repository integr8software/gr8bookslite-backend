import { ApiProperty } from '@nestjs/swagger';
import { VehicleTypeStatus } from '#gr8neo/prisma/books';

export class VehicleTypeResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() name!: string;
  @ApiProperty() description!: string;
  @ApiProperty({ enum: VehicleTypeStatus }) status!: VehicleTypeStatus;
  @ApiProperty({ nullable: true, type: String }) createdBy!: string | null;
  @ApiProperty() createdAt!: Date;
  @ApiProperty({ nullable: true, type: String }) updatedBy!: string | null;
  @ApiProperty({ nullable: true, type: Date }) updatedAt!: Date | null;
}

export class VehicleTypeOptionResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() name!: string;
}

export class VehicleTypeStatisticsResponseDto {
  @ApiProperty() totalVehicleTypes!: number;
  @ApiProperty() activeVehicleTypes!: number;
  @ApiProperty() inactiveVehicleTypes!: number;
}

export class VehicleTypePermissionsResponseDto {
  @ApiProperty() canView!: boolean;
  @ApiProperty() canCreate!: boolean;
  @ApiProperty() canUpdate!: boolean;
  @ApiProperty() canExport!: boolean;
}

export class VehicleTypePaginationResponseDto {
  @ApiProperty() page!: number;
  @ApiProperty() limit!: number;
  @ApiProperty() total!: number;
  @ApiProperty() totalPages!: number;
}

export class VehicleTypeListResponseDto {
  @ApiProperty({ type: [VehicleTypeResponseDto] }) vehicleTypes!: VehicleTypeResponseDto[];
  @ApiProperty({ type: VehicleTypeStatisticsResponseDto }) statistics!: VehicleTypeStatisticsResponseDto;
  @ApiProperty({ type: VehicleTypePaginationResponseDto }) pagination!: VehicleTypePaginationResponseDto;
  @ApiProperty({ type: VehicleTypePermissionsResponseDto }) permissions!: VehicleTypePermissionsResponseDto;
}

export class VehicleTypeOptionsResponseDto {
  @ApiProperty({ type: [VehicleTypeOptionResponseDto] }) vehicleTypes!: VehicleTypeOptionResponseDto[];
}

export class VehicleTypeContainerResponseDto {
  @ApiProperty({ type: VehicleTypeResponseDto }) vehicleType!: VehicleTypeResponseDto;
  @ApiProperty({ type: VehicleTypePermissionsResponseDto }) permissions!: VehicleTypePermissionsResponseDto;
}

export class SaveVehicleTypeResponseDto {
  @ApiProperty() message!: string;
  @ApiProperty({ type: VehicleTypeResponseDto }) vehicleType!: VehicleTypeResponseDto;
}
