import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { TaxStatus } from '#gr8neo/prisma/books';
import { PermissionAction } from '../../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../../../common/utils/module-access.util';
import { canAccessModuleAction } from '../../../../common/utils/module-permissions.util';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { ChartOfAccountsLookupService } from '../../../../books/maintenance/chart-of-accounts/lookups/chart-of-accounts-lookup.service';
import { PartyLookupService } from '../../../../books/maintenance/party-maintenance/lookups/party-lookup.service';
import { ResponsibilityCenterLookupService } from '../../../../books/maintenance/responsibility-center/lookups/responsibility-center-lookup.service';

const CreditMemoModuleCode = 'CM';

@Injectable()
export class CreditMemoLookupService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly chartOfAccountsLookupService: ChartOfAccountsLookupService,
    private readonly partyLookupService: PartyLookupService,
    private readonly responsibilityCenterLookupService: ResponsibilityCenterLookupService,
  ) {}

  async findOptions(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);

    const canPrepare = [PermissionAction.VIEW, PermissionAction.CREATE, PermissionAction.UPDATE].some((action) =>
      canAccessModuleAction(user, companyId, CreditMemoModuleCode, action),
    );

    if (!canPrepare) {
      throw new ForbiddenException('You do not have permission to prepare credit memos.');
    }

    const [accounts, parties, responsibilityCenters, taxCodes] = await Promise.all([
      this.chartOfAccountsLookupService.findPostingOptionsForCompanyUser(user, {}),
      this.partyLookupService.findOptionsForCompanyUser(user, { detail: 'complete' }),
      this.responsibilityCenterLookupService.findOptionsForCompanyUser(user, {}),
      this.findTaxCodes(),
    ]);

    return {
      accounts: accounts.accounts,
      parties: parties.parties,
      responsibilityCenters: responsibilityCenters.responsibilityCenters,
      taxCodes,
    };
  }

  private async findTaxCodes() {
    const taxCodes = await this.prisma.tax.findMany({
      where: {
        status: TaxStatus.ACTIVE,
      },
      orderBy: [{ transactionType: 'asc' }, { taxType: 'asc' }, { sortOrder: 'asc' }, { taxCode: 'asc' }],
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
