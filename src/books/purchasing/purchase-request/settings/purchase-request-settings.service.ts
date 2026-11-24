import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { PermissionAction } from '../../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { ensureModuleAction } from '../../../../common/utils/module-permissions.util';
import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { ModuleSettingsService, type ModuleSettingClient } from '../../../system-administration/module-settings/module-settings.service';
import { SavePurchaseRequestSettingsDto } from './dto/save-purchase-request-settings.dto';

export const PurchaseRequestSettingsModuleCode = 'PR';

export const DefaultPurchaseRequestSettings = {
  allowRequestorOverride: false,
};

export type PurchaseRequestSettings = {
  // When false, the Requestor is always the signed-in user's employee record.
  allowRequestorOverride: boolean;
};

/** Purchase Request settings, owned by the Purchase Request module and layered company → branch. */
@Injectable()
export class PurchaseRequestSettingsService implements OnModuleInit {
  constructor(
    private readonly core: CoreLookupService,
    private readonly moduleSettings: ModuleSettingsService,
  ) {}

  onModuleInit() {
    this.moduleSettings.registerContributor('purchaseRequest', (companyId, branchUnitId) => this.getPurchaseRequestSettings(companyId, branchUnitId));
  }

  /** Effective settings for a company or branch (branch values override company values). */
  async getPurchaseRequestSettings(companyId: number, branchUnitId?: number | null, client?: ModuleSettingClient): Promise<PurchaseRequestSettings> {
    const layers = await this.moduleSettings.readLayers(companyId, branchUnitId, PurchaseRequestSettingsModuleCode, client);
    const settings = { ...layers.company, ...layers.branch };
    return {
      allowRequestorOverride:
        typeof settings.allowRequestorOverride === 'boolean' ? settings.allowRequestorOverride : DefaultPurchaseRequestSettings.allowRequestorOverride,
    };
  }

  async savePurchaseRequestSettings(user: AuthUser, dto: SavePurchaseRequestSettingsDto) {
    if (!user.companyId) throw new BadRequestException('Select an active company first.');
    const companyId = user.companyId;
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'MS', PermissionAction.UPDATE, 'You do not have permission to update Module Settings.');
    const branchUnitId = dto.branchUnitId ?? null;
    if (branchUnitId !== null) await this.moduleSettings.assertBranch(companyId, branchUnitId);
    const settings: PurchaseRequestSettings = { allowRequestorOverride: dto.allowRequestorOverride };
    await this.moduleSettings.writeLayer(companyId, branchUnitId, PurchaseRequestSettingsModuleCode, settings, user.id);
    return { purchaseRequest: settings };
  }
}
