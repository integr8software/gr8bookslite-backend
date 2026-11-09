import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { ItemSupplierDto, ItemSupplierResponseDto } from './item-supplier.dto';
import { UpsertItemPricingDto } from './item-pricing.dto';
import { Type, Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsEnum, IsInt, IsNotEmpty, IsString, Matches, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';

export enum ItemBasicInfoStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
}

export enum ItemBasicInfoType {
  GOODS = 'Goods',
  SERVICES = 'Services',
  EXPENSES = 'Expenses',
  FIXED_ASSET = 'Fixed Asset',
}

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateItemBasicInfoDto {
  @ApiPropertyOptional({ type: UpsertItemPricingDto, description: 'Initial item pricing. Omit to use zero-value defaults.' })
  @ValidateIf((_o, value) => value !== undefined)
  @ValidateNested()
  @Type(() => UpsertItemPricingDto)
  pricing?: UpsertItemPricingDto;

  @ApiPropertyOptional({ minimum: 1, description: 'Active branch used to resolve automatic item numbering.' })
  @ValidateIf((_o, value) => value !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  branchUnitId?: number;

  @ApiPropertyOptional({ type: [ItemSupplierDto], maxItems: 100, description: 'Replace all supplier rows. Nonempty lists require exactly one default.' })
  @ValidateIf((_o, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ItemSupplierDto)
  suppliers?: ItemSupplierDto[];

  @ApiProperty({ maxLength: 50 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  code!: string;

  @ApiPropertyOptional({ maxLength: 100 })
  @ValidateIf((_o, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  skuCode?: string;

  @ApiProperty({ maxLength: 150 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name!: string;

  @ApiProperty({ enum: ItemBasicInfoType })
  @IsEnum(ItemBasicInfoType)
  itemType!: ItemBasicInfoType;

  @ApiPropertyOptional({ maxLength: 100 })
  @ValidateIf((_o, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  barcode?: string;

  @ApiProperty({ pattern: '^[1-9][0-9]*$' })
  @IsString()
  @Matches(/^[1-9][0-9]*$/)
  categoryId!: string;

  @ApiProperty({ pattern: '^[1-9][0-9]*$' })
  @IsString()
  @Matches(/^[1-9][0-9]*$/)
  unitOfMeasurementId!: string;

  @ApiPropertyOptional({ maxLength: 150 })
  @ValidateIf((_o, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @MaxLength(150)
  brand?: string;

  @ApiPropertyOptional({ maxLength: 150 })
  @ValidateIf((_o, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @MaxLength(150)
  model?: string;

  @ApiPropertyOptional({ maxLength: 100 })
  @ValidateIf((_o, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  externalReferenceCode?: string;

  @ApiPropertyOptional({ type: String, nullable: true, pattern: '^[1-9][0-9]*$' })
  @ValidateIf((_o, value) => value !== undefined && value !== null)
  @IsString()
  @Matches(/^[1-9][0-9]*$/)
  responsibilityCenterId?: string | null;

  @ApiPropertyOptional({ maxLength: 500 })
  @ValidateIf((_o, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({ type: [String], maxItems: 50, description: 'JSON array of unique tag strings.' })
  @ValidateIf((_o, value) => value !== undefined)
  @Transform(({ value }: { value: unknown }) => (Array.isArray(value) ? value.map((tag: unknown) => (typeof tag === 'string' ? tag.trim() : tag)) : value))
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique((tag: unknown) => (typeof tag === 'string' ? tag.toLowerCase() : tag))
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxLength(50, { each: true })
  tags?: string[];

  @ApiPropertyOptional({ enum: ItemBasicInfoStatus })
  @ValidateIf((_o, value) => value !== undefined)
  @IsEnum(ItemBasicInfoStatus)
  status?: ItemBasicInfoStatus;
}

export class UpdateItemBasicInfoDto extends PartialType(
  OmitType(CreateItemBasicInfoDto, ['branchUnitId', 'pricing'] as const),
  { skipNullProperties: false },
) {}

export class ItemBasicInfoResponseDto extends OmitType(CreateItemBasicInfoDto, ['branchUnitId', 'itemType', 'pricing'] as const) {
  @ApiProperty({ type: [ItemSupplierResponseDto] }) suppliers: ItemSupplierResponseDto[] = [];
  @ApiProperty() id!: string;
  @ApiPropertyOptional({ enum: ItemBasicInfoType, nullable: true }) itemType?: ItemBasicInfoType | null;
  @ApiProperty() categoryName!: string;
  @ApiProperty() unitOfMeasurementSymbol!: string;
  @ApiProperty() responsibilityCenterName!: string;
  @ApiPropertyOptional({ type: Number }) costPrice?: number;
  @ApiPropertyOptional({ type: Number }) wholesalePrice?: number;
  @ApiPropertyOptional({ type: Number }) wholesaleQuantity?: number;
  @ApiPropertyOptional({ type: Number }) promoPrice?: number;
  @ApiPropertyOptional({ type: Number }) discount?: number;
  @ApiPropertyOptional({ type: Number }) sellingPrice?: number;
  @ApiPropertyOptional({ type: Number }) suggestedPrice?: number;
  @ApiPropertyOptional({ type: String, nullable: true }) taxTreatment?: string | null;
}

export class ItemBasicInfoListResponseDto {
  @ApiProperty({ type: [ItemBasicInfoResponseDto] }) items!: ItemBasicInfoResponseDto[];
}

export class ItemBasicInfoOptionResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  code!: string;

  @ApiPropertyOptional()
  skuCode?: string;

  @ApiProperty()
  name!: string;

  @ApiPropertyOptional()
  barcode?: string;

  @ApiProperty()
  categoryId!: string;

  @ApiProperty()
  categoryName!: string;

  @ApiProperty()
  unitOfMeasurementId!: string;

  @ApiProperty()
  unitOfMeasurementSymbol!: string;

  @ApiPropertyOptional()
  brand?: string;

  @ApiPropertyOptional()
  model?: string;

  @ApiPropertyOptional()
  externalReferenceCode?: string;

  @ApiProperty({ nullable: true })
  responsibilityCenterId!: string | null;

  @ApiProperty()
  responsibilityCenterName!: string;

  @ApiPropertyOptional()
  description?: string;

  @ApiProperty({ type: [String] })
  tags!: string[];

  @ApiProperty({ enum: ItemBasicInfoStatus })
  status!: ItemBasicInfoStatus;

  @ApiPropertyOptional({ type: Number })
  costPrice?: number;

  @ApiPropertyOptional({ type: Number })
  wholesalePrice?: number;

  @ApiPropertyOptional({ type: Number })
  wholesaleQuantity?: number;

  @ApiPropertyOptional({ type: Number })
  promoPrice?: number;

  @ApiPropertyOptional({ type: Number })
  discount?: number;

  @ApiPropertyOptional({ type: Number })
  sellingPrice?: number;

  @ApiPropertyOptional({ type: Number })
  suggestedPrice?: number;

  @ApiPropertyOptional({ type: String, nullable: true })
  taxTreatment?: string | null;
}

export class ItemBasicInfoOptionsResponseDto {
  @ApiProperty({ type: [ItemBasicInfoOptionResponseDto] })
  items!: ItemBasicInfoOptionResponseDto[];
}
