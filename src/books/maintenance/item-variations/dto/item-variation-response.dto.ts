import { ApiProperty } from '@nestjs/swagger';
import { ItemAttributeStatus, ItemAttributeUsage, ItemAttributeValueStatus } from '#gr8neo/prisma/books';

export class ItemVariationValueResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  label!: string;

  @ApiProperty()
  isUsed!: boolean;

  @ApiProperty({ enum: ItemAttributeValueStatus })
  status!: ItemAttributeValueStatus;
}

export class ItemVariationResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: ItemAttributeUsage })
  usage!: ItemAttributeUsage;

  @ApiProperty({ type: [ItemVariationValueResponseDto] })
  values!: ItemVariationValueResponseDto[];

  @ApiProperty()
  requiredOnItem!: boolean;

  @ApiProperty()
  affectsStock!: boolean;

  @ApiProperty({ enum: ItemAttributeStatus })
  status!: ItemAttributeStatus;

  @ApiProperty({ nullable: true })
  createdBy!: string | null;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty({ nullable: true })
  updatedBy!: string | null;

  @ApiProperty({ nullable: true })
  updatedAt!: string | null;
}

export class ItemVariationOptionResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: ItemAttributeUsage })
  usage!: ItemAttributeUsage;

  @ApiProperty()
  requiredOnItem!: boolean;

  @ApiProperty()
  affectsStock!: boolean;

  @ApiProperty({ enum: ItemAttributeStatus })
  status!: ItemAttributeStatus;

  @ApiProperty({ type: [ItemVariationValueResponseDto] })
  values!: ItemVariationValueResponseDto[];
}

export class ItemVariationsStatisticsResponseDto {
  @ApiProperty()
  totalVariations!: number;

  @ApiProperty()
  activeVariations!: number;

  @ApiProperty()
  inactiveVariations!: number;

  @ApiProperty()
  totalValues!: number;

  @ApiProperty()
  activeValues!: number;

  @ApiProperty()
  inactiveValues!: number;
}

export class ItemVariationsPermissionsResponseDto {
  @ApiProperty()
  canView!: boolean;

  @ApiProperty()
  canCreate!: boolean;

  @ApiProperty()
  canUpdate!: boolean;

  @ApiProperty()
  canExport!: boolean;

  @ApiProperty()
  canImport!: boolean;
}

export class ItemVariationsListResponseDto {
  @ApiProperty({ type: [ItemVariationResponseDto] })
  variations!: ItemVariationResponseDto[];

  @ApiProperty({ type: ItemVariationsPermissionsResponseDto })
  permissions!: ItemVariationsPermissionsResponseDto;

  @ApiProperty({ type: ItemVariationsStatisticsResponseDto })
  statistics!: ItemVariationsStatisticsResponseDto;
}

export class ItemVariationOptionsResponseDto {
  @ApiProperty({ type: [ItemVariationOptionResponseDto] })
  variations!: ItemVariationOptionResponseDto[];
}

export class SaveItemVariationResponseDto {
  @ApiProperty()
  message!: string;

  @ApiProperty({ type: ItemVariationResponseDto })
  variation!: ItemVariationResponseDto;
}
