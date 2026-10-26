import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { Injectable } from '@nestjs/common';
import { ItemCategoryStatus } from '#gr8neo/prisma/books';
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
        behaviors: true,
        allowSubCategory: true,
        status: true,
      },
    });

    return categories.map((category) => ({
      id: category.id.toString(),
      code: category.code,
      name: category.name,
      description: category.description,
      parentId: category.parentId?.toString() ?? null,
      behaviors: category.behaviors,
      allowSubCategory: category.allowSubCategory,
      status: category.status,
    }));
  }
}
