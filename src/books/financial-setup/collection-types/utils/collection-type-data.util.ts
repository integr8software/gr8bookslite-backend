import { BadRequestException } from '@nestjs/common';
import { ChartAccountStatus, DefaultAccountTemplateType, Prisma, ServiceAccountSetupMode } from '#gr8neo/prisma/books';
import { CollectionTypeOptionQueryDto } from '../dto/collection-type-option-query.dto';
import { GetCollectionTypeDto } from '../dto/get-collection-type.dto';

export const SupportedCollectionTypeTemplateTypes = [DefaultAccountTemplateType.COLLECTION] as const;

export function buildCollectionTypeListWhere(companyId: number, query: GetCollectionTypeDto): Prisma.DefaultAccountWhereInput {
  const search = query.search?.trim();

  return {
    companyId,
    deletedAt: null,
    ...(query.type ? { type: query.type } : {}),
    ...(!query.type ? { type: { in: [...SupportedCollectionTypeTemplateTypes] } } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.accountSetupMode ? { accountSetupMode: query.accountSetupMode } : {}),
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { description: { contains: search, mode: 'insensitive' } },
            {
              expenseCoa: {
                accountCode: { contains: search, mode: 'insensitive' },
              },
            },
            {
              revenueCoa: {
                accountCode: { contains: search, mode: 'insensitive' },
              },
            },
            {
              assetCoa: {
                accountCode: { contains: search, mode: 'insensitive' },
              },
            },
          ],
        }
      : {}),
  };
}

export function buildCollectionTypeOrderBy(query: GetCollectionTypeDto): Prisma.DefaultAccountOrderByWithRelationInput[] {
  const sortBy = query.sortBy ?? 'name';
  const sortDirection = query.sortDirection ?? 'asc';

  return [{ [sortBy]: sortDirection }, { id: 'asc' }];
}

export function buildDefaultAccountOptionWhere(
  companyId: number,
  query: CollectionTypeOptionQueryDto,
  type?: DefaultAccountTemplateType,
): Prisma.DefaultAccountWhereInput {
  const search = query.search?.trim();

  return {
    companyId,
    deletedAt: null,
    type: type ?? { in: [DefaultAccountTemplateType.EXPENSE, DefaultAccountTemplateType.COLLECTION] },
    status: query.status ?? ChartAccountStatus.ACTIVE,
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { description: { contains: search, mode: 'insensitive' } },
            { expenseCoa: { accountCode: { contains: search, mode: 'insensitive' } } },
            { expenseCoa: { accountTitle: { contains: search, mode: 'insensitive' } } },
            { revenueCoa: { accountCode: { contains: search, mode: 'insensitive' } } },
            { revenueCoa: { accountTitle: { contains: search, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };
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

export function ensureSupportedDefaultAccountType(type: DefaultAccountTemplateType | undefined): void {
  if (type && !SupportedCollectionTypeTemplateTypes.includes(type as (typeof SupportedCollectionTypeTemplateTypes)[number])) {
    throw new BadRequestException('Collection type must be Collection.');
  }
}

export function validateAccountSetup(
  dto: { revenueCoaId?: string | null },
  accountSetupMode: ServiceAccountSetupMode,
  options?: { requireExistingAccount?: boolean },
): void {
  if (accountSetupMode === ServiceAccountSetupMode.EXISTING && options?.requireExistingAccount && !dto.revenueCoaId?.trim()) {
    throw new BadRequestException('Account is required when selecting an existing account.');
  }
}
