import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsString, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';
import { CreateItemBasicInfoDto, ItemBasicInfoResponseDto } from './item-basic-info.dto';

export class ImportItemRowDto extends OmitType(CreateItemBasicInfoDto, ['code', 'branchUnitId'] as const) {
  @ApiPropertyOptional({ type: String, maxLength: 50, description: 'Leave blank when automatic item numbering is configured.' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(50)
  code = '';
}

export class ImportItemsDto {
  @ApiPropertyOptional({ minimum: 1 })
  @ValidateIf((_object, value) => value !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  branchUnitId?: number;

  @ApiProperty({ type: [ImportItemRowDto], minItems: 1, maxItems: 500 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => ImportItemRowDto)
  items!: ImportItemRowDto[];
}

export class ItemImportFailureDto {
  @ApiProperty({ description: 'One-based row index within this request.' })
  row!: number;

  @ApiProperty()
  message!: string;
}

export class ImportItemsResponseDto {
  @ApiProperty({ type: [ItemBasicInfoResponseDto] })
  items!: ItemBasicInfoResponseDto[];

  @ApiProperty()
  importedCount!: number;

  @ApiProperty({ type: ItemImportFailureDto, nullable: true })
  failure!: ItemImportFailureDto | null;
}
