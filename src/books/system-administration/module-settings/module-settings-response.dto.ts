import { ApiProperty } from '@nestjs/swagger';
// Module-owned settings shapes are referenced only to describe the runtime payload; the
// owning module computes them through a registered contributor.
import { CashAdvanceSettingsResponseDto } from '../../cash-disbursements/cash-advance/settings/dto/cash-advance-settings-response.dto';
import { PurchaseRequestSettingsResponseDto } from '../../purchasing/purchase-request/settings/dto/purchase-request-settings-response.dto';
import { SalesInvoiceSettingsResponseDto } from '../../sales/sales-invoice/settings/dto/sales-invoice-settings-response.dto';

export class ModuleSettingsModuleResponseDto {
  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ nullable: true, type: String })
  description!: string | null;
}

export class ModuleSettingsBranchResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty({ nullable: true, type: String })
  code!: string | null;

  @ApiProperty()
  name!: string;
}

export class ModuleSettingsResponseDto {
  @ApiProperty({ type: () => ModuleSettingsModuleResponseDto, isArray: true })
  modules!: ModuleSettingsModuleResponseDto[];

  @ApiProperty({ type: () => ModuleSettingsBranchResponseDto, isArray: true })
  branches!: ModuleSettingsBranchResponseDto[];

  @ApiProperty({ type: () => CashAdvanceSettingsResponseDto, description: 'Effective Cash Advance settings for the requested scope.' })
  cashAdvance!: CashAdvanceSettingsResponseDto;

  @ApiProperty({ type: () => PurchaseRequestSettingsResponseDto, description: 'Effective Purchase Request settings for the requested scope.' })
  purchaseRequest!: PurchaseRequestSettingsResponseDto;

  @ApiProperty({ type: () => SalesInvoiceSettingsResponseDto, description: 'Effective Sales Invoice settings for the requested scope.' })
  salesInvoice!: SalesInvoiceSettingsResponseDto;
}
