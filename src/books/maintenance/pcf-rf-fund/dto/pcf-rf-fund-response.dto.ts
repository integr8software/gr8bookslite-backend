import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class PcfRfFundResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: ['PETTY_CASH', 'REVOLVING_FUND'] }) fundType!: 'PETTY_CASH' | 'REVOLVING_FUND';
  @ApiProperty() fundCode!: string;
  @ApiProperty() fundName!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) custodianPartyId!: string | null;
  @ApiProperty() custodianName!: string;
  @ApiProperty() authorizedAmount!: number;
  @ApiProperty() location!: string;
  @ApiPropertyOptional({ nullable: true, type: Number }) branchUnitId!: number | null;
  @ApiProperty() isActive!: boolean;
  @ApiProperty() remarks!: string;
  @ApiProperty() createdAt!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) updatedAt!: string | null;
}

export class PcfRfFundPaginationDto {
  @ApiProperty() page!: number;
  @ApiProperty() limit!: number;
  @ApiProperty() total!: number;
  @ApiProperty() totalPages!: number;
}

export class PcfRfFundPermissionsDto {
  @ApiProperty() canView!: boolean;
  @ApiProperty() canCreate!: boolean;
  @ApiProperty() canUpdate!: boolean;
}

export class PcfRfFundListResponseDto {
  @ApiProperty({ type: () => PcfRfFundResponseDto, isArray: true }) records!: PcfRfFundResponseDto[];
  @ApiProperty({ type: () => PcfRfFundPaginationDto }) pagination!: PcfRfFundPaginationDto;
  @ApiProperty({ type: () => PcfRfFundPermissionsDto }) permissions!: PcfRfFundPermissionsDto;
}
