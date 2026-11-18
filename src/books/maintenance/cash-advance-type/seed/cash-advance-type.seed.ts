import type { BooksSeedTransaction } from '../../../../prisma/books-seed-client';
import { formatTransactionNumber } from '../../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';

export const CashAdvanceTypeSeedNames = [
  'Business Travel',
  'Local Transportation',
  'Meals & Representation',
  'Office Supplies',
  'Operations Expenses',
  'Project Expenses',
  'Site Expenses',
  'Purchase of Materials',
  'Emergency Expenses',
  'Petty Cash Replenishment',
  'Training & Seminar',
  'Government Fees & Permits',
  'Client-Related Expenses',
  'Employee-Related Expenses',
  'Miscellaneous Business Expenses',
] as const;

export async function seedCompanyCashAdvanceTypeDefaults(tx: BooksSeedTransaction, companyId: number) {
  const defaults = await tx.defaultAccount.findMany({
    where: {
      companyId,
      type: 'EXPENSE',
      name: { equals: 'Advances To Employees', mode: 'insensitive' },
      status: 'ACTIVE',
      deletedAt: null,
      expenseCoa: { companyId, status: 'ACTIVE', deletedAt: null, isPostingAccount: true, accountType: 'ASSET' },
    },
    select: { id: true },
  });
  const advanceDisbursementTypeId = defaults.length === 1 ? defaults[0].id : null;
  const existing = await tx.cashAdvanceType.findMany({ where: { companyId }, select: { name: true, code: true } });
  const names = new Set(existing.map((record) => record.name.toLowerCase()));
  const codes = new Set(existing.map((record) => record.code.toUpperCase()));
  let created = 0;
  let nextNumber = 1;

  for (const name of CashAdvanceTypeSeedNames) {
    if (names.has(name.toLowerCase())) continue;
    let code = formatTransactionNumber({ prefix: 'CATM', padding: 6, suffix: '' }, nextNumber);
    while (codes.has(code.toUpperCase())) {
      nextNumber += 1;
      code = formatTransactionNumber({ prefix: 'CATM', padding: 6, suffix: '' }, nextNumber);
    }
    await tx.cashAdvanceType.create({ data: { companyId, code, name, status: 'ACTIVE', advanceDisbursementTypeId } });
    names.add(name.toLowerCase());
    codes.add(code.toUpperCase());
    nextNumber += 1;
    created += 1;
  }

  return created;
}
