import { BadRequestException } from '@nestjs/common';
import { ChartAccountStatus, Prisma } from '#gr8neo/prisma/books';
import { CollectionTypeOptionQueryDto } from '../dto/collection-type-option-query.dto';
import { GetCollectionTypeDto } from '../dto/get-collection-type.dto';

export function buildCollectionTypeListWhere(companyId: number, query: GetCollectionTypeDto): Prisma.CollectionTypeWhereInput {
  const search = query.search?.trim();

  return {
    companyId,
    deletedAt: null,
    ...(query.status ? { status: query.status } : {}),
    ...(query.accountSetupMode ? { accountSetupMode: query.accountSetupMode } : {}),
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { description: { contains: search, mode: 'insensitive' } },
            {
              revenueCoa: {
                accountCode: { contains: search, mode: 'insensitive' },
              },
            },
          ],
        }
      : {}),
  };
}

export function buildCollectionTypeOrderBy(query: GetCollectionTypeDto): Prisma.CollectionTypeOrderByWithRelationInput[] {
  const sortBy = !query.sortBy || query.sortBy === 'type' ? 'name' : query.sortBy;
  const sortDirection = query.sortDirection ?? 'asc';

  return [{ [sortBy]: sortDirection }, { id: 'asc' }];
}

function optionWhere(companyId: number, query: CollectionTypeOptionQueryDto, accountRelation: 'revenueCoa' | 'expenseCoa') {
  const search = query.search?.trim();

  return {
    companyId,
    deletedAt: null,
    status: query.status ?? ChartAccountStatus.ACTIVE,
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: 'insensitive' as const } },
            { description: { contains: search, mode: 'insensitive' as const } },
            { [accountRelation]: { accountCode: { contains: search, mode: 'insensitive' as const } } },
            { [accountRelation]: { accountTitle: { contains: search, mode: 'insensitive' as const } } },
          ],
        }
      : {}),
  };
}

export function buildCollectionTypeOptionWhere(companyId: number, query: CollectionTypeOptionQueryDto): Prisma.CollectionTypeWhereInput {
  return optionWhere(companyId, query, 'revenueCoa');
}

export function buildReceiptDisbursementTypeOptionWhere(companyId: number, query: CollectionTypeOptionQueryDto): Prisma.DisbursementTypeWhereInput {
  return optionWhere(companyId, query, 'expenseCoa');
}

export function validateDefaultAccountName(value: string | undefined): string {
  const description = value?.trim();

  if (!description) {
    throw new BadRequestException('Collection Type Name is required.');
  }

  return description;
}

export function normalizeTemplateDescription(value: string | undefined): string | null {
  const description = value?.trim();
  return description ? description : null;
}
