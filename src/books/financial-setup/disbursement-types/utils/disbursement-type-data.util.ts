import { BadRequestException } from '@nestjs/common';
import { ChartAccountStatus, Prisma } from '#gr8neo/prisma/books';
import { DisbursementTypeOptionQueryDto } from '../dto/disbursement-type-option-query.dto';
import { GetDisbursementTypeDto } from '../dto/get-disbursement-type.dto';

export function buildDisbursementTypeListWhere(companyId: number, query: GetDisbursementTypeDto): Prisma.DisbursementTypeWhereInput {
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
              expenseCoa: {
                accountCode: { contains: search, mode: 'insensitive' },
              },
            },
          ],
        }
      : {}),
  };
}

export function buildDisbursementTypeOrderBy(query: GetDisbursementTypeDto): Prisma.DisbursementTypeOrderByWithRelationInput[] {
  const sortBy = !query.sortBy || query.sortBy === 'type' ? 'name' : query.sortBy;
  const sortDirection = query.sortDirection ?? 'asc';

  return [{ [sortBy]: sortDirection }, { id: 'asc' }];
}

export function buildDisbursementTypeOptionWhere(companyId: number, query: DisbursementTypeOptionQueryDto): Prisma.DisbursementTypeWhereInput {
  const search = query.search?.trim();

  return {
    companyId,
    deletedAt: null,
    status: query.status ?? ChartAccountStatus.ACTIVE,
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { description: { contains: search, mode: 'insensitive' } },
            { expenseCoa: { accountCode: { contains: search, mode: 'insensitive' } } },
            { expenseCoa: { accountTitle: { contains: search, mode: 'insensitive' } } },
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
