import { ApiProperty } from '@nestjs/swagger';

export type PurchaseRequestImportField = 'itemCode' | 'barcode' | 'description' | 'uom' | 'quantity' | 'lotNo' | 'cost' | 'responsibilityCenter';

export class AnalyzePurchaseRequestImportResponseDto {
  @ApiProperty({ enum: ['ai', 'rules'] })
  assistance!: 'ai' | 'rules';

  @ApiProperty({ type: 'array', items: { type: 'string', nullable: true } })
  mapping!: (PurchaseRequestImportField | null)[];
}
