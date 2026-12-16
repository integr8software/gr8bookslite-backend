import type { Prisma } from '#gr8neo/prisma/books';
import { DisbursementTypeInclude } from '../prisma/disbursement-type-template.include';

export type DisbursementTypePayload = Prisma.DisbursementTypeGetPayload<{
  include: typeof DisbursementTypeInclude;
}>;

export type DisbursementTypePrismaClient = Prisma.TransactionClient;

export type GeneratedDefaultAccount = NonNullable<DisbursementTypePayload['expenseCoa']>;
