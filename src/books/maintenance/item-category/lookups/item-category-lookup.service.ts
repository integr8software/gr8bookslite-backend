import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { Injectable } from '@nestjs/common';
import { ItemCategoryAccountingSetupMode, ItemCategoryStatus } from '#gr8neo/prisma/books';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';

import { getActiveCompanyId } from '../../../../common/utils/module-access.util';
@Injectable()
export class ItemCategoryLookupService {
  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  private get prisma() {
    return this.prismaProvider.persistence;
  }

  async findOptionsForCompanyUser(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);

    return {
      categories: await this.findOptions({ companyId }),
    };
  }

  async findOptions({ companyId }: { companyId: number }) {
    const categories = await this.prisma.itemCategory.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: ItemCategoryStatus.ACTIVE,
      },
      orderBy: [{ parentId: 'asc' }, { name: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        parentId: true,
        accountingSetupMode: true,
        requiresInventoryAccount: true,
        requiresSalesAccount: true,
        requiresCostOfSalesAccount: true,
        requiresExpenseAccount: true,
        inventoryAccount: { select: { accountCode: true, accountTitle: true } },
        salesAccount: { select: { accountCode: true, accountTitle: true } },
        costOfSalesAccount: { select: { accountCode: true, accountTitle: true } },
        expenseAccount: { select: { accountCode: true, accountTitle: true } },
        behaviors: true,
        allowSubCategory: true,
        status: true,
      },
    });

    const categoriesById = new Map(categories.map((category) => [category.id.toString(), category]));
    const effectiveEntriesById = new Map<string, ItemCategoryAccountEntries>();
    const resolveEffectiveEntries = (categoryId: string, path = new Set<string>()): ItemCategoryAccountEntries => {
      const cached = effectiveEntriesById.get(categoryId);
      if (cached) return cached;

      const category = categoriesById.get(categoryId);
      if (!category || path.has(categoryId)) return createEmptyAccountEntries();

      const parentEntries =
        category.accountingSetupMode === ItemCategoryAccountingSetupMode.INHERIT && category.parentId
          ? resolveEffectiveEntries(category.parentId.toString(), new Set([...path, categoryId]))
          : createEmptyAccountEntries();
      const configuredEntries =
        category.accountingSetupMode === ItemCategoryAccountingSetupMode.AUTO_CREATE
          ? {
              inventoryAccount: category.inventoryAccount,
              salesAccount: category.salesAccount,
              costOfSalesAccount: category.costOfSalesAccount,
              expenseAccount: category.expenseAccount,
            }
          : parentEntries;
      const effectiveEntries: ItemCategoryAccountEntries = {
        inventoryAccount: category.requiresInventoryAccount ? configuredEntries.inventoryAccount : null,
        salesAccount: category.requiresSalesAccount ? configuredEntries.salesAccount : null,
        costOfSalesAccount: category.requiresCostOfSalesAccount ? configuredEntries.costOfSalesAccount : null,
        expenseAccount: category.requiresExpenseAccount ? configuredEntries.expenseAccount : null,
      };

      effectiveEntriesById.set(categoryId, effectiveEntries);
      return effectiveEntries;
    };

    return categories.map((category) => ({
      id: category.id.toString(),
      code: category.code,
      name: category.name,
      description: category.description,
      parentId: category.parentId?.toString() ?? null,
      behaviors: category.behaviors,
      allowSubCategory: category.allowSubCategory,
      effectiveAccountEntries: resolveEffectiveEntries(category.id.toString()),
      status: category.status,
    }));
  }
}

type ItemCategoryAccountEntry = { accountCode: string; accountTitle: string } | null;
type ItemCategoryAccountEntries = {
  inventoryAccount: ItemCategoryAccountEntry;
  salesAccount: ItemCategoryAccountEntry;
  costOfSalesAccount: ItemCategoryAccountEntry;
  expenseAccount: ItemCategoryAccountEntry;
};

function createEmptyAccountEntries(): ItemCategoryAccountEntries {
  return {
    inventoryAccount: null,
    salesAccount: null,
    costOfSalesAccount: null,
    expenseAccount: null,
  };
}
