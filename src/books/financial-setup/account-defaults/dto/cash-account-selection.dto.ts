import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';

export const CashAccountSelectionModes = ['single', 'multiple'] as const;
export type CashAccountSelectionMode = (typeof CashAccountSelectionModes)[number];

export class CashAccountSelectionDto {
  @ApiProperty({
    enum: CashAccountSelectionModes,
    description: 'single: vouchers credit the Cash on Hand account only. multiple: vouchers pick any posting account under the Cash on Hand Group.',
    example: 'single',
  })
  @IsIn(CashAccountSelectionModes)
  cashAccountSelection: CashAccountSelectionMode;
}

export const CashAccountSelectionModuleCode = 'CV';

export function readCashAccountSelection(settings: Record<string, unknown> | null | undefined): CashAccountSelectionMode {
  return settings?.cashAccountSelection === 'multiple' ? 'multiple' : 'single';
}
