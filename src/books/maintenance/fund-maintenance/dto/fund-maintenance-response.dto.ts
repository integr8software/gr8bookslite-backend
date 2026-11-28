import { ApiProperty } from '@nestjs/swagger';
import { FundClassification, FundStatus } from '#gr8neo/prisma/books';

export class FundMaintenanceCodeNameResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() name!: string;
}

export class FundMaintenanceAccountResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() title!: string;
}

/** Fund fields shared by selectors and the full record. */
export class FundMaintenanceReferenceResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() fundCode!: string;
  @ApiProperty() fundName!: string;
  @ApiProperty({ enum: FundClassification }) classification!: FundClassification;
  @ApiProperty({ enum: FundStatus }) status!: FundStatus;
  @ApiProperty() currencyCode!: string;
  @ApiProperty({ nullable: true, type: Number }) branchUnitId!: number | null;
  @ApiProperty({ type: FundMaintenanceCodeNameResponseDto }) custodian!: FundMaintenanceCodeNameResponseDto;
  @ApiProperty({ type: FundMaintenanceCodeNameResponseDto }) responsibilityCenter!: FundMaintenanceCodeNameResponseDto;
}

export class FundMaintenanceResponseDto extends FundMaintenanceReferenceResponseDto {
  @ApiProperty({ type: FundMaintenanceCodeNameResponseDto, nullable: true }) project!: FundMaintenanceCodeNameResponseDto | null;
  @ApiProperty({ type: FundMaintenanceAccountResponseDto }) fundAccount!: FundMaintenanceAccountResponseDto;
  @ApiProperty() remarks!: string;
  @ApiProperty({ nullable: true, type: Date }) activatedAt!: Date | null;
  @ApiProperty({ nullable: true, type: String }) createdBy!: string | null;
  @ApiProperty() createdAt!: Date;
  @ApiProperty({ nullable: true, type: String }) updatedBy!: string | null;
  @ApiProperty({ nullable: true, type: Date }) updatedAt!: Date | null;
}

export class FundMaintenanceStatisticsResponseDto {
  @ApiProperty() totalFunds!: number;
  @ApiProperty() activeFunds!: number;
  @ApiProperty() pendingFundingFunds!: number;
  @ApiProperty() suspendedFunds!: number;
  @ApiProperty() closedFunds!: number;
}

export class FundMaintenancePermissionsResponseDto {
  @ApiProperty() canView!: boolean;
  @ApiProperty() canCreate!: boolean;
  @ApiProperty() canUpdate!: boolean;
  @ApiProperty() canExport!: boolean;
}

export class FundMaintenancePaginationResponseDto {
  @ApiProperty() page!: number;
  @ApiProperty() limit!: number;
  @ApiProperty() total!: number;
  @ApiProperty() totalPages!: number;
}

export class FundMaintenanceListResponseDto {
  @ApiProperty({ type: [FundMaintenanceResponseDto] }) funds!: FundMaintenanceResponseDto[];
  @ApiProperty({ type: FundMaintenanceStatisticsResponseDto }) statistics!: FundMaintenanceStatisticsResponseDto;
  @ApiProperty({ type: FundMaintenancePaginationResponseDto }) pagination!: FundMaintenancePaginationResponseDto;
  @ApiProperty({ type: FundMaintenancePermissionsResponseDto }) permissions!: FundMaintenancePermissionsResponseDto;
}

export class FundMaintenanceOptionsResponseDto {
  @ApiProperty({ type: [FundMaintenanceReferenceResponseDto] }) funds!: FundMaintenanceReferenceResponseDto[];
}

export class FundMaintenanceContainerResponseDto {
  @ApiProperty({ type: FundMaintenanceResponseDto }) fund!: FundMaintenanceResponseDto;
  @ApiProperty({ type: FundMaintenancePermissionsResponseDto }) permissions!: FundMaintenancePermissionsResponseDto;
}

export class SaveFundMaintenanceResponseDto {
  @ApiProperty() message!: string;
  @ApiProperty({ type: FundMaintenanceResponseDto }) fund!: FundMaintenanceResponseDto;
}
