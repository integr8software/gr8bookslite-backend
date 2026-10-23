import { BadRequestException } from '@nestjs/common';
import { ChartAccountStatus, DefaultAccountTemplateType, Prisma, ServiceAccountSetupMode } from '#gr8neo/prisma/books';
import { DisbursementTypeOptionQueryDto } from '../dto/disbursement-type-option-query.dto';
import { GetDisbursementTypeDto } from '../dto/get-disbursement-type.dto';

export const SupportedDisbursementTypeTemplateTypes = [DefaultAccountTemplateType.EXPENSE] as const;

export function buildDisbursementTypeListWhere(companyId: number, query: GetDisbursementTypeDto): Prisma.DefaultAccountWhereInput {
  const search = query.search?.trim();

  return {
    companyId,
    deletedAt: null,
    ...(query.type ? { type: query.type } : {}),
    ...(!query.type ? { type: { in: [...SupportedDisbursementTypeTemplateTypes] } } : {}),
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

export function buildDisbursementTypeOrderBy(query: GetDisbursementTypeDto): Prisma.DefaultAccountOrderByWithRelationInput[] {
  const sortBy = query.sortBy ?? 'name';
  const sortDirection = query.sortDirection ?? 'asc';

  return [{ [sortBy]: sortDirection }, { id: 'asc' }];
}

export function buildDefaultAccountOptionWhere(
  companyId: number,
  query: DisbursementTypeOptionQueryDto,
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
    throw new BadRequestException('Disbursement Type Name is required.');
  }

  return description;
}

export function normalizeTemplateDescription(value: string | undefined): string | null {
  const description = value?.trim();
  return description ? description : null;
}

export function ensureSupportedDefaultAccountType(type: DefaultAccountTemplateType | undefined): void {
  if (type && !SupportedDisbursementTypeTemplateTypes.includes(type as (typeof SupportedDisbursementTypeTemplateTypes)[number])) {
    throw new BadRequestException('Disbursement type must be Expense.');
  }
}

export function validateAccountSetup(
  dto: { expenseCoaId?: string | null },
  accountSetupMode: ServiceAccountSetupMode,
  options?: { requireExistingAccount?: boolean },
): void {
  if (accountSetupMode === ServiceAccountSetupMode.EXISTING && options?.requireExistingAccount && !dto.expenseCoaId?.trim()) {
    throw new BadRequestException('Account is required when selecting an existing account.');
  }
}
