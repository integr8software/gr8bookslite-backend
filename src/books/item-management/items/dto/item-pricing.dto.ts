import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsNumber, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class UpsertItemPricingDto {
  @ApiPropertyOptional({ type: Number, default: 0, minimum: 0 })
  @ValidateIf((_o, value) => value !== undefined)
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  cost?: number;

  @ApiPropertyOptional({ type: Number, default: 0, minimum: 0 })
  @ValidateIf((_o, value) => value !== undefined)
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  wholesalePrice?: number;

  @ApiPropertyOptional({ type: Number, default: 1, minimum: 1 })
  @ValidateIf((_o, value) => value !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  wholesaleQuantity?: number;

  @ApiPropertyOptional({ type: Number, default: 0, minimum: 0 })
  @ValidateIf((_o, value) => value !== undefined)
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  promoPrice?: number;

  @ApiPropertyOptional({ type: Number, default: 0, minimum: 0, maximum: 100, description: 'Discount percentage.' })
  @ValidateIf((_o, value) => value !== undefined)
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  discount?: number;

  @ApiPropertyOptional({ type: Number, default: 0, minimum: 0 })
  @ValidateIf((_o, value) => value !== undefined)
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  sellingPrice?: number;

  @ApiPropertyOptional({ type: Number, default: 0, minimum: 0 })
  @ValidateIf((_o, value) => value !== undefined)
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  suggestedPrice?: number;

  @ApiPropertyOptional({ type: String, maxLength: 100, nullable: true })
  @ValidateIf((_o, value) => value !== undefined && value !== null)
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  taxTreatment?: string | null;
}

export class ItemPricingResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  itemId!: string;

  @ApiProperty({ type: Number })
  cost!: number;

  @ApiPropertyOptional({ type: Number })
  wholesalePrice?: number;

  @ApiPropertyOptional({ type: Number })
  wholesaleQuantity?: number;

  @ApiPropertyOptional({ type: Number })
  promoPrice?: number;

  @ApiPropertyOptional({ type: Number, description: 'Discount percentage.' })
  discount?: number;

  @ApiProperty({ type: Number })
  sellingPrice!: number;

  @ApiProperty({ type: Number })
  suggestedPrice!: number;

  @ApiPropertyOptional({ type: String, nullable: true })
  taxTreatment?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  updatedAt?: string | null;
}
