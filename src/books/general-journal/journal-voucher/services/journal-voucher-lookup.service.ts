import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { ChartAccountStatus, TaxStatus } from '#gr8neo/prisma/books';
import { PermissionAction } from '../../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../../../common/utils/module-access.util';
import { canAccessModuleAction } from '../../../../common/utils/module-permissions.util';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { ChartOfAccountsLookupService } from '../../../financial-setup/chart-of-accounts/lookups/chart-of-accounts-lookup.service';
import { PartyLookupService } from '../../../parties/lookups/party-lookup.service';
import { ResponsibilityCenterLookupService } from '../../../financial-setup/responsibility-centers/lookups/responsibility-center-lookup.service';
import { CashAdvanceSettingsService } from '../../../cash-disbursements/cash-advance/settings/cash-advance-settings.service';

const JournalVoucherModuleCode = 'JV';
const JournalVoucherTaxOptionFilters = [
  { transactionType: 'Purchases', taxType: 'INPUT VAT' },
  { transactionType: 'Sales', taxType: 'OUTPUT VAT' },
  { transactionType: 'Purchases', taxType: 'EWT' },
  { transactionType: 'Sales', taxType: 'CWT' },
  { transactionType: 'Purchases', taxType: 'FWT' },
] as const;

@Injectable()
export class JournalVoucherLookupService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly chartOfAccountsLookupService: ChartOfAccountsLookupService,
    private readonly partyLookupService: PartyLookupService,
    private readonly responsibilityCenterLookupService: ResponsibilityCenterLookupService,
    private readonly cashAdvanceSettings: CashAdvanceSettingsService,
  ) {}

  async findOptions(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);

    const canPrepare = [PermissionAction.VIEW, PermissionAction.CREATE, PermissionAction.UPDATE].some((action) =>
      canAccessModuleAction(user, companyId, JournalVoucherModuleCode, action),
    );

    if (!canPrepare) {
      throw new ForbiddenException('You do not have permission to prepare journal vouchers.');
    }

    const [accounts, parties, responsibilityCenters, taxCodes, cashAdvanceSettings] = await Promise.all([
      this.chartOfAccountsLookupService.findPostingOptionsForCompanyUser(user, {}),
      this.partyLookupService.findOptionsForCompanyUser(user, { detail: 'complete' }),
      this.responsibilityCenterLookupService.findOptionsForCompanyUser(user, {}),
      this.findTaxCodes(),
      this.cashAdvanceSettings.getCashAdvanceSettings(companyId),
    ]);

    return {
      accounts: accounts.accounts,
      parties: parties.parties,
      responsibilityCenters: responsibilityCenters.responsibilityCenters,
      taxCodes,
      // Liquidation reimbursements credit this account when the employee has no Employee Payable Disbursement Type.
      cashAdvanceEmployeePayableAccountId: cashAdvanceSettings.employeePayableAccountId,
    };
  }

  async findMaintenanceTypes(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const canPrepare = ['JV', 'APV', 'CV', 'DV'].some((moduleCode) =>
      [PermissionAction.VIEW, PermissionAction.CREATE, PermissionAction.UPDATE].some((action) => canAccessModuleAction(user, companyId, moduleCode, action)),
    );
    if (!canPrepare) {
      throw new ForbiddenException('You do not have permission to view voucher maintenance types.');
    }

    const accountSelect = { id: true, accountCode: true, accountTitle: true } as const;
    const [services, disbursementTypes, collectionTypes] = await Promise.all([
      this.prisma.serviceMaintenance.findMany({
        where: {
          companyId,
          deletedAt: null,
          status: ChartAccountStatus.ACTIVE,
          OR: [{ revenueCoa: { status: ChartAccountStatus.ACTIVE } }, { expenseCoa: { status: ChartAccountStatus.ACTIVE } }],
        },
        select: { id: true, serviceName: true, revenueCoa: { select: accountSelect }, expenseCoa: { select: accountSelect } },
        orderBy: [{ serviceName: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.disbursementType.findMany({
        where: { companyId, deletedAt: null, status: ChartAccountStatus.ACTIVE, expenseCoa: { status: ChartAccountStatus.ACTIVE } },
        select: { id: true, name: true, expenseCoa: { select: accountSelect } },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.collectionType.findMany({
        where: { companyId, deletedAt: null, status: ChartAccountStatus.ACTIVE, revenueCoa: { status: ChartAccountStatus.ACTIVE } },
        select: { id: true, name: true, revenueCoa: { select: accountSelect } },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),
    ]);
    const option = (id: bigint, source: 'DISBURSEMENT' | 'COLLECTION', name: string, account: { id: bigint; accountCode: string; accountTitle: string }) => ({
      id: id.toString(),
      source,
      name,
      accountId: account.id.toString(),
      accountCode: account.accountCode,
      accountTitle: account.accountTitle,
    });

    return {
      options: [
        ...services.map((service) => {
          // A SALES service has a revenue account, a PURCHASES service an expense account; the where clause guarantees one.
          const account = (service.revenueCoa ?? service.expenseCoa)!;
          return {
            id: service.id.toString(),
            source: 'SERVICE' as const,
            name: service.serviceName,
            accountId: account.id.toString(),
            accountCode: account.accountCode,
            accountTitle: account.accountTitle,
          };
        }),
        ...disbursementTypes.map((item) => option(item.id, 'DISBURSEMENT', item.name, item.expenseCoa!)),
        ...collectionTypes.map((item) => option(item.id, 'COLLECTION', item.name, item.revenueCoa!)),
      ],
    };
  }

  private async findTaxCodes() {
    const taxCodes = await this.prisma.tax.findMany({
      where: {
        status: TaxStatus.ACTIVE,
        OR: JournalVoucherTaxOptionFilters.map((filter) => ({
          transactionType: filter.transactionType,
          taxType: filter.taxType,
        })),
      },
      orderBy: [{ transactionType: 'asc' }, { taxType: 'asc' }, { sortOrder: 'asc' }, { taxCode: 'asc' }, { taxDescription: 'asc' }],
      select: {
        atc: true,
        id: true,
        natureOfIncome: true,
        officialAtcCode: true,
        sortOrder: true,
        sourceKey: true,
        status: true,
        taxAlias: true,
        taxCode: true,
        taxDescription: true,
        taxExempt: true,
        taxRate: true,
        taxType: true,
        transactionType: true,
      },
    });

    return taxCodes.map((taxCode) => ({
      ...taxCode,
      id: taxCode.id.toString(),
      taxRate: taxCode.taxRate.toString(),
    }));
  }
}
