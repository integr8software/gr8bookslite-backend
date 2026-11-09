import { Prisma } from '#gr8neo/prisma/books';

export const PartyInclude = {
  addresses: {
    orderBy: [{ isDefault: 'desc' }, { id: 'asc' }],
  },
  customerAdvanceAccount: true,
  defaultPayableAccount: true,
  defaultReceivableAccount: true,
  employeeAdvanceAccount: true,
  employeeAdvanceDisbursementType: { include: { expenseCoa: true } },
  employeePayableDisbursementType: { include: { expenseCoa: true } },
  partyEntityType: true,
  term: true,
  liquidationTerm: true,
  defaultResponsibilityCenter: true,
  defaultPaymentType: true,
  defaultBankAccount: true,
  vendorAdvanceAccount: true,
} satisfies Prisma.PartyInclude;
