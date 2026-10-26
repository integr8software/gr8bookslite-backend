import { BadRequestException } from '@nestjs/common';
import { TaxStatus } from '#gr8neo/prisma/books';

type TaxCodeFilter = { equals: string; mode: 'insensitive' };
type TaxClient = {
  tax: {
    findMany(args: {
      where: {
        status: TaxStatus;
        taxType: { in: string[] };
        transactionType?: string;
        id?: number;
        OR?: Array<{ taxCode?: TaxCodeFilter; officialAtcCode?: TaxCodeFilter; atc?: TaxCodeFilter }>;
      };
      select: { id: true };
      take: number;
    }): Promise<Array<{ id: number }>>;
  };
};

export type TaxResolutionOptions = {
  taxTypes: readonly string[];
  label?: string;
  transactionType?: string;
  fallbackTransactionType?: string;
};

/**
 * Resolve a Tax foreign key from an ID or a legacy code. The caller chooses
 * which Tax types are valid for its transaction; ambiguous codes are rejected.
 */
export async function resolveTaxId(
  db: TaxClient,
  id: number | string | null | undefined,
  code: string | null | undefined,
  options: TaxResolutionOptions,
): Promise<number | null> {
  const label = options.label ?? 'Tax';
  if (options.taxTypes.length === 0) {
    throw new BadRequestException('At least one tax type is required.');
  }
  const numericId = id === null || id === undefined || id === '' ? null : Number(id);
  if (numericId !== null && (!Number.isSafeInteger(numericId) || numericId <= 0)) {
    throw new BadRequestException(`${label} ID must be a positive integer.`);
  }
  const normalizedCode = code?.trim() || null;
  if (numericId === null && normalizedCode === null) return null;

  const matches = await db.tax.findMany({
    where: {
      status: TaxStatus.ACTIVE,
      taxType: { in: [...options.taxTypes] },
      ...(options.transactionType || (numericId === null && options.fallbackTransactionType)
        ? { transactionType: options.transactionType ?? options.fallbackTransactionType }
        : {}),
      ...(numericId !== null
        ? { id: numericId }
        : {
            OR: [
              { taxCode: { equals: normalizedCode!, mode: 'insensitive' as const } },
              { officialAtcCode: { equals: normalizedCode!, mode: 'insensitive' as const } },
              { atc: { equals: normalizedCode!, mode: 'insensitive' as const } },
            ],
          }),
    },
    select: { id: true },
    take: 2,
  });
  if (matches.length !== 1) {
    throw new BadRequestException(matches.length ? `${label} code is ambiguous; supply its tax ID.` : `${label} was not found or is inactive.`);
  }
  return matches[0].id;
}
