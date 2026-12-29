import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { Injectable } from '@nestjs/common';
import { AccountNature, ChartAccountStatus } from '#gr8neo/prisma/books';
import { PermissionAction } from '../../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../../common/utils/module-permissions.util';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { DisbursementTypeOptionQueryDto } from '../dto/disbursement-type-option-query.dto';
import { buildDisbursementTypeOptionWhere } from '../utils/disbursement-type-data.util';
import { findSelectableExpenseAccounts } from '../utils/disbursement-type-account.util';

@Injectable()
export class DisbursementTypeLookupService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  async findExpenseOptionsForCompanyUser(user: AuthUser, query: DisbursementTypeOptionQueryDto) {
    const companyId = await this.ensureOptionAccess(user);

    return {
      options: await this.findDisbursementTypeOptions(companyId, query),
    };
  }

  async findAccountOptionsForCompanyUser(user: AuthUser, context: { moduleCode: string; label: string }) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, context.moduleCode, PermissionAction.VIEW, `You do not have permission to view ${context.label}.`);

    const accounts = await findSelectableExpenseAccounts(companyId, this.prisma);

    return {
      accounts: accounts.map((account) => ({
        id: account.id.toString(),
        accountNumber: account.accountCode,
        accountTitle: account.accountTitle,
        accountType: account.accountType,
        statementGroup: 'Income Statement',
        statementSection: account.statementSection ?? 'Expenses',
        normalBalance: account.accountNature === AccountNature.CREDIT ? 'Credit' : 'Debit',
        accountCategory: 'Detail',
        description: account.description ?? account.accountTitle,
        status: account.status === ChartAccountStatus.ACTIVE ? 'Active' : 'Inactive',
      })),
    };
  }

  async findDisbursementTypeOptions(companyId: number, query: DisbursementTypeOptionQueryDto) {
    const disbursementTypes = await this.prisma.disbursementType.findMany({
      where: buildDisbursementTypeOptionWhere(companyId, query),
      select: {
        id: true,
        name: true,
        description: true,
        status: true,
        expenseCoa: {
          select: {
            id: true,
            accountCode: true,
            accountTitle: true,
            accountType: true,
            accountNature: true,
          },
        },
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });

    return disbursementTypes.map(({ expenseCoa, ...disbursementType }) => ({
      id: disbursementType.id.toString(),
      type: 'EXPENSE' as const,
      defaultAccountName: disbursementType.name,
      description: disbursementType.description ?? '',
      status: disbursementType.status,
      chartAccountId: expenseCoa?.id.toString() ?? null,
      accountCode: expenseCoa?.accountCode ?? null,
      accountTitle: expenseCoa?.accountTitle ?? null,
      accountType: expenseCoa?.accountType ?? null,
      accountNature: expenseCoa?.accountNature ?? null,
    }));
  }

  private async ensureOptionAccess(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    return companyId;
  }
}
