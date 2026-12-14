import type { BooksSeedTransaction } from '../../../../prisma/books-seed-client';
import { formatTransactionNumber } from '../../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';

export const CashAdvanceTypeSeedNames = [
  'Business Travel',
  'Local Transportation',
  'Meals & Representation',
  'Office Supplies',
  'General Operations',
  'Project Activities',
  'Site Operations',
  'Material Procurement',
  'Emergency Needs',
  'Training & Seminars',
  'Government Fees & Permits',
  'Client Activities',
  'Employee Activities',
  'Miscellaneous',
] as const;

export async function seedCompanyCashAdvanceTypeDefaults(tx: BooksSeedTransaction, companyId: number, skip: ReadonlySet<string> = new Set()) {
  const defaults = await tx.defaultAccount.findMany({
    where: {
      companyId,
      type: 'EXPENSE',
      name: { equals: 'Advances To Employees', mode: 'insensitive' },
      status: 'ACTIVE',
      deletedAt: null,
      expenseCoa: { companyId, status: 'ACTIVE', deletedAt: null, isPostingAccount: true, accountType: 'ASSET' },
    },
    select: { expenseCoaId: true },
  });
  const advanceAccountId = defaults.length === 1 ? defaults[0].expenseCoaId : null;
  const existing = await tx.cashAdvanceType.findMany({ where: { companyId }, select: { name: true, code: true } });
  const names = new Set(existing.map((record) => record.name.toLowerCase()));
  const codes = new Set(existing.map((record) => record.code.toUpperCase()));
  let created = 0;
  let nextNumber = 1;

  for (const name of CashAdvanceTypeSeedNames) {
    if (names.has(name.toLowerCase())) continue;
    if (skip.has(name)) continue;
    let code = formatTransactionNumber({ prefix: 'CATM', padding: 6, suffix: '' }, nextNumber);
    while (codes.has(code.toUpperCase())) {
      nextNumber += 1;
      code = formatTransactionNumber({ prefix: 'CATM', padding: 6, suffix: '' }, nextNumber);
    }
    // Saves and activation require an Advance Account, so a type seeded without one starts inactive.
    await tx.cashAdvanceType.create({ data: { companyId, code, name, status: advanceAccountId ? 'ACTIVE' : 'INACTIVE', advanceAccountId } });
    names.add(name.toLowerCase());
    codes.add(code.toUpperCase());
    nextNumber += 1;
    created += 1;
  }

  return created;
}
