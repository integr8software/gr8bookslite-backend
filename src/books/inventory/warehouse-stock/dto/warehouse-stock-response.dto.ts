import { ApiProperty } from '@nestjs/swagger';

export class WarehouseStockItemResponseDto {
  @ApiProperty({ example: '1:12' }) id!: string;
  @ApiProperty({ example: '1' }) warehouseId!: string;
  @ApiProperty({ example: 'WH-001' }) warehouseCode!: string;
  @ApiProperty({ example: 'Main Warehouse' }) warehouseName!: string;
  @ApiProperty({ example: '12' }) itemId!: string;
  @ApiProperty({ example: 'ITM-0012' }) itemCode!: string;
  @ApiProperty({ example: 'Bond Paper A4' }) itemName!: string;
  @ApiProperty({ example: 'Office Supplies' }) category!: string;
  @ApiProperty({ example: 'Ream' }) uom!: string;
  @ApiProperty({ example: 245.5 }) unitCost!: number;
  @ApiProperty({ example: 40 }) onHand!: number;
  @ApiProperty({ example: 50 }) openingQuantity!: number;
  @ApiProperty({ example: 10 }) deliveredQuantity!: number;
  @ApiProperty({ example: '40.000000', description: 'Exact on-hand quantity as a decimal string' }) onHandExact!: string;
}

export class WarehouseStockMovementResponseDto {
  @ApiProperty({ example: 'DR-15:3' }) id!: string;
  @ApiProperty({ example: '1' }) warehouseId!: string;
  @ApiProperty({ example: '12' }) itemId!: string;
  @ApiProperty({ example: '2026-11-25' }) date!: string;
  @ApiProperty({ example: 'DR-000015' }) referenceNumber!: string;
  @ApiProperty({ example: 10 }) quantityOut!: number;
  @ApiProperty({ example: '10.000000', description: 'Exact quantity out as a decimal string' }) quantityOutExact!: string;
  @ApiProperty({ example: 40 }) balance!: number;
}

export class WarehouseStockItemOptionResponseDto {
  @ApiProperty({ example: '12' }) id!: string;
  @ApiProperty({ example: 'ITM-0012' }) code!: string;
  @ApiProperty({ example: 'Bond Paper A4' }) name!: string;
}

export class WarehouseStockResponseDto {
  @ApiProperty({ type: [WarehouseStockItemResponseDto] }) stocks!: WarehouseStockItemResponseDto[];
  @ApiProperty({ type: [WarehouseStockMovementResponseDto] }) movements!: WarehouseStockMovementResponseDto[];
  @ApiProperty({ example: true }) canEditOpening!: boolean;
  @ApiProperty({ type: [WarehouseStockItemOptionResponseDto] }) itemOptions!: WarehouseStockItemOptionResponseDto[];
}
