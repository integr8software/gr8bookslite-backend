import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type, Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { ItemBasicInfoType } from './item-basic-info.dto';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class QuickEntryItemDto {
  @ApiPropertyOptional({ maxLength: 50, description: 'Required when item numbering is manual.' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(50)
  code?: string;

  @ApiProperty({ maxLength: 150 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name!: string;

  @ApiProperty({ enum: ItemBasicInfoType })
  @IsEnum(ItemBasicInfoType)
  itemType!: ItemBasicInfoType;

  @ApiProperty({ pattern: '^[1-9][0-9]*$' })
  @IsString()
  @Matches(/^[1-9][0-9]*$/)
  categoryId!: string;

  @ApiProperty({ pattern: '^[1-9][0-9]*$' })
  @IsString()
  @Matches(/^[1-9][0-9]*$/)
  unitOfMeasurementId!: string;

  @ApiPropertyOptional({ maxLength: 150 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(150)
  brand?: string;

  @ApiProperty({ minimum: 0 })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  cost!: number;

  @ApiProperty({ minimum: 0 })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  wholesalePrice!: number;

  @ApiProperty({ minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  wholesaleQuantity!: number;

  @ApiProperty({ minimum: 0 })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  promoPrice!: number;

  @ApiProperty({ minimum: 0, maximum: 100, description: 'Discount percentage.' })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  discount!: number;

  @ApiProperty({ minimum: 0 })
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  suggestedPrice!: number;

  @ApiProperty({ maxLength: 100 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  taxTreatment!: string;
}

export class CreateItemsQuickEntryDto {
  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  branchUnitId?: number;

  @ApiProperty({ type: [QuickEntryItemDto], minItems: 1, maxItems: 50 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => QuickEntryItemDto)
  items!: QuickEntryItemDto[];
}
