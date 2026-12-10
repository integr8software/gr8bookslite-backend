import { BadRequestException, Injectable } from '@nestjs/common';
import { ChartAccountStatus, ChartAccountType } from '#gr8neo/prisma/books';
import { CashVoucherSettingsPermissionCode } from '../../../../common/constants/module-permission-catalog.constant';
import { PermissionAction } from '../../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../../common/utils/id.util';
import { ensureModuleAction } from '../../../../common/utils/module-permissions.util';
import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { ModuleSettingsService } from '../../../system-administration/module-settings/module-settings.service';
import { SaveCashVoucherSettingsDto } from './dto/save-cash-voucher-settings.dto';

export const CashVoucherSettingsModuleCode = 'CV';

const DefaultCashAccountWhere = {
  status: ChartAccountStatus.ACTIVE,
  deletedAt: null,
  isPostingAccount: true,
  accountType: ChartAccountType.ASSET,
};

/**
 * Cash Voucher Settings (decision 2026-12-10): one company-wide Default Cash Account,
 * stored in the company `ModuleSetting` row for `CV`. `CV_SETTINGS:update` grants view and save.
 */
@Injectable()
export class CashVoucherSettingsService {
  constructor(
    private readonly books: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly moduleSettings: ModuleSettingsService,
  ) {}

  async getSettings(user: AuthUser) {
    const companyId = await this.authorize(user);
    return { defaultCashAccount: await this.findDefaultCashAccount(companyId) };
  }

  async saveSettings(user: AuthUser, dto: SaveCashVoucherSettingsDto) {
    const companyId = await this.authorize(user);
    const accountId = dto.defaultCashAccountId ? parsePositiveBigIntId(dto.defaultCashAccountId, 'Default Cash Account ID') : null;
    if (accountId) {
      const account = await this.books.persistence.chartAccount.findFirst({
        where: { id: accountId, companyId, ...DefaultCashAccountWhere },
        select: { id: true },
      });
      if (!account) throw new BadRequestException('Select an active posting asset account.');
    }
    await this.moduleSettings.writeLayer(companyId, null, CashVoucherSettingsModuleCode, { defaultCashAccountId: accountId?.toString() ?? null }, user.id);
    return { message: 'Cash Voucher settings saved.', defaultCashAccount: await this.findDefaultCashAccount(companyId) };
  }

  /** The configured account while it is still an active posting asset account; otherwise null. */
  async findDefaultCashAccount(companyId: number) {
    const { company } = await this.moduleSettings.readLayers(companyId, null, CashVoucherSettingsModuleCode);
    const storedId = typeof company.defaultCashAccountId === 'string' ? company.defaultCashAccountId : null;
    if (!storedId) return null;
    const account = await this.books.persistence.chartAccount.findFirst({
      where: { id: BigInt(storedId), companyId, ...DefaultCashAccountWhere },
      select: { id: true, accountCode: true, accountTitle: true },
    });
    return account ? { accountId: account.id.toString(), accountCode: account.accountCode, accountTitle: account.accountTitle } : null;
  }

  private async authorize(user: AuthUser) {
    if (!user.companyId) throw new BadRequestException('Select an active company first.');
    const companyId = user.companyId;
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      CashVoucherSettingsPermissionCode,
      PermissionAction.UPDATE,
      'You do not have permission to manage Cash Voucher Settings.',
    );
    return companyId;
  }
}
