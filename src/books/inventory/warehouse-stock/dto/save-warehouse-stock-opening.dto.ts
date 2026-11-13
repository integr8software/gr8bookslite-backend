import { IsString, Matches } from 'class-validator';

export class SaveWarehouseStockOpeningDto {
  @IsString()
  @Matches(/^\d+$/)
  warehouseId!: string;

  @IsString()
  @Matches(/^\d+$/)
  itemId!: string;

  @IsString()
  @Matches(/^\d{1,12}(\.\d{1,6})?$/)
  quantity!: string;
}
