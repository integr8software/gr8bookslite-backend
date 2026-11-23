import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PurchaseRequestStatus } from '#gr8neo/prisma/books';

export class PurchaseRequestEntryResponseDto {
  @ApiProperty()
  id!: string;

  @ApiPropertyOptional({ nullable: true })
  itemId!: string | null;

  @ApiPropertyOptional({ nullable: true })
  serviceMaintenanceId!: string | null;

  @ApiPropertyOptional({ nullable: true })
  itemCode!: string | null;

  @ApiPropertyOptional({ nullable: true })
  barcode!: string | null;

  @ApiProperty()
  description!: string;

  @ApiPropertyOptional({ nullable: true })
  uom!: string | null;

  @ApiProperty()
  qty!: number;

  @ApiPropertyOptional({ nullable: true })
  lotNo!: string | null;

  @ApiProperty()
  cost!: number;

  @ApiProperty()
  vatInclusive!: boolean;

  @ApiPropertyOptional({ nullable: true })
  responsibilityCenterId!: string | null;

  @ApiPropertyOptional({ nullable: true })
  responsibilityCenter!: string | null;
}

export class PurchaseRequestResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  branchUnitId!: number;

  @ApiProperty()
  branchName!: string;

  @ApiProperty()
  transNo!: string;

  @ApiPropertyOptional({ nullable: true })
  temporaryId!: string | null;

  @ApiProperty()
  prDate!: string;

  @ApiProperty()
  partyId!: string;

  @ApiProperty()
  partyCode!: string;

  @ApiProperty()
  partyName!: string;

  @ApiProperty()
  purchaseType!: string;

  @ApiPropertyOptional({ nullable: true })
  vendorAddress!: string | null;

  @ApiPropertyOptional({ nullable: true })
  deliveryAddress!: string | null;

  @ApiPropertyOptional({ nullable: true })
  deliveryLocation!: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  requestorPartyId!: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  requestorCode!: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  requestorName!: string | null;

  @ApiProperty()
  partialDelivery!: boolean;

  @ApiProperty()
  vatInclusive!: boolean;

  @ApiPropertyOptional({ nullable: true })
  projectResponsibilityCenterId!: string | null;

  @ApiPropertyOptional({ nullable: true })
  projectCode!: string | null;

  @ApiPropertyOptional({ nullable: true })
  projectName!: string | null;

  @ApiProperty()
  currency!: string;

  @ApiProperty()
  exchangeRate!: number;

  @ApiPropertyOptional({ nullable: true })
  forDepartment!: string | null;

  @ApiPropertyOptional({ nullable: true })
  bomNo!: string | null;

  @ApiPropertyOptional({ nullable: true })
  remarks!: string | null;

  @ApiProperty({ enum: PurchaseRequestStatus })
  status!: PurchaseRequestStatus;

  @ApiProperty({ type: 'array', items: { type: 'object' } })
  attachments!: Record<string, unknown>[];

  @ApiProperty({ type: [PurchaseRequestEntryResponseDto] })
  items!: PurchaseRequestEntryResponseDto[];

  @ApiProperty()
  createdAt!: string;

  @ApiPropertyOptional({ nullable: true })
  updatedAt!: string | null;
}

export class PurchaseRequestContainerResponseDto {
  @ApiProperty({ type: PurchaseRequestResponseDto })
  purchaseRequest!: PurchaseRequestResponseDto;
}

export class PurchaseRequestPaginationResponseDto {
  @ApiProperty()
  page!: number;

  @ApiProperty()
  limit!: number;

  @ApiProperty()
  total!: number;

  @ApiProperty()
  totalPages!: number;
}

export class PurchaseRequestListResponseDto {
  @ApiProperty({ type: [PurchaseRequestResponseDto] })
  purchaseRequests!: PurchaseRequestResponseDto[];

  @ApiProperty({ type: PurchaseRequestPaginationResponseDto })
  pagination!: PurchaseRequestPaginationResponseDto;
}

export class PurchaseRequestTypeResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: ['ACTIVE'] })
  status!: 'ACTIVE';
}

export class PurchaseRequestTypesResponseDto {
  @ApiProperty({ type: [PurchaseRequestTypeResponseDto] })
  purchaseTypes!: PurchaseRequestTypeResponseDto[];
}

export class PurchaseRequestRequestorResponseDto {
  @ApiPropertyOptional({ nullable: true, type: String, description: 'Employee Party ID; null when the user has no employee record.' })
  partyId!: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  partyCode!: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  partyName!: string | null;
}

export class PurchaseRequestRequestorContextResponseDto {
  @ApiProperty({ description: 'Whether the signed-in user may pick another employee as Requestor.' })
  allowRequestorOverride!: boolean;

  @ApiProperty({ type: () => PurchaseRequestRequestorResponseDto })
  defaultRequestor!: PurchaseRequestRequestorResponseDto;
}
