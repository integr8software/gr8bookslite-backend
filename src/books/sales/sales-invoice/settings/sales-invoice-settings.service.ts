import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { PermissionAction } from '../../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { ensureModuleAction } from '../../../../common/utils/module-permissions.util';
import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { ModuleSettingsService, type ModuleSettingClient } from '../../../system-administration/module-settings/module-settings.service';
import { SaveSalesInvoiceSettingsDto } from './dto/save-sales-invoice-settings.dto';

export const SalesInvoiceSettingsModuleCode = 'SI';

export const DefaultSalesInvoiceSettings = {
  allowTermsOverride: false,
  vatRegistered: true,
  pricesVatInclusive: false,
  allowManualDiscounts: false,
  maxLineDiscountPercent: 0,
};

export type SalesInvoiceSettings = {
  // Users may change the payment terms defaulted from the linked Delivery Receipt or customer.
  allowTermsOverride: boolean;
  // Non-VAT companies charge no output VAT on any Sales Invoice line.
  vatRegistered: boolean;
  // Default VAT treatment of selling prices when the customer has no 'Inclusive' tax treatment.
  pricesVatInclusive: boolean;
  // Off: a line discount must come from Discount Maintenance (or the Sales Order line copied through a DR).
  allowManualDiscounts: boolean;
  // Highest line discount as % of the line gross; 0 means no limit.
  maxLineDiscountPercent: number;
};

/** Sales Invoice settings, owned by the Sales Invoice module and layered company → branch. */
@Injectable()
export class SalesInvoiceSettingsService implements OnModuleInit {
  constructor(
    private readonly core: CoreLookupService,
    private readonly moduleSettings: ModuleSettingsService,
  ) {}

  onModuleInit() {
    this.moduleSettings.registerContributor('salesInvoice', (companyId, branchUnitId) => this.getSalesInvoiceSettings(companyId, branchUnitId));
  }

  /** Effective settings for a company or branch (branch values override company values). */
  async getSalesInvoiceSettings(companyId: number, branchUnitId?: number | null, client?: ModuleSettingClient): Promise<SalesInvoiceSettings> {
    const layers = await this.moduleSettings.readLayers(companyId, branchUnitId, SalesInvoiceSettingsModuleCode, client);
    const settings = { ...layers.company, ...layers.branch };
    return {
      allowTermsOverride: typeof settings.allowTermsOverride === 'boolean' ? settings.allowTermsOverride : DefaultSalesInvoiceSettings.allowTermsOverride,
      vatRegistered: typeof settings.vatRegistered === 'boolean' ? settings.vatRegistered : DefaultSalesInvoiceSettings.vatRegistered,
      pricesVatInclusive: typeof settings.pricesVatInclusive === 'boolean' ? settings.pricesVatInclusive : DefaultSalesInvoiceSettings.pricesVatInclusive,
      allowManualDiscounts:
        typeof settings.allowManualDiscounts === 'boolean' ? settings.allowManualDiscounts : DefaultSalesInvoiceSettings.allowManualDiscounts,
      maxLineDiscountPercent:
        typeof settings.maxLineDiscountPercent === 'number' && settings.maxLineDiscountPercent >= 0 && settings.maxLineDiscountPercent <= 100
          ? settings.maxLineDiscountPercent
          : DefaultSalesInvoiceSettings.maxLineDiscountPercent,
    };
  }

  async saveSalesInvoiceSettings(user: AuthUser, dto: SaveSalesInvoiceSettingsDto) {
    if (!user.companyId) throw new BadRequestException('Select an active company first.');
    const companyId = user.companyId;
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'MS', PermissionAction.UPDATE, 'You do not have permission to update Module Settings.');
    const branchUnitId = dto.branchUnitId ?? null;
    if (branchUnitId !== null) await this.moduleSettings.assertBranch(companyId, branchUnitId);
    const current = await this.getSalesInvoiceSettings(companyId, branchUnitId);
    const settings: SalesInvoiceSettings = {
      allowTermsOverride: dto.allowTermsOverride ?? current.allowTermsOverride,
      vatRegistered: dto.vatRegistered ?? current.vatRegistered,
      pricesVatInclusive: dto.pricesVatInclusive ?? current.pricesVatInclusive,
      allowManualDiscounts: dto.allowManualDiscounts ?? current.allowManualDiscounts,
      maxLineDiscountPercent: dto.maxLineDiscountPercent ?? current.maxLineDiscountPercent,
    };
    await this.moduleSettings.writeLayer(companyId, branchUnitId, SalesInvoiceSettingsModuleCode, settings, user.id);
    return { salesInvoice: settings };
  }
}
