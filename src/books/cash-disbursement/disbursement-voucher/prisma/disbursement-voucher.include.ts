import { Prisma } from '#gr8neo/prisma/books';

export const DisbursementVoucherInclude = {
  party: true,
  creditAccount: true,
  project: true,
  cashAdvanceSettlementDocument: { select: { purpose: true, cashAdvanceId: true } },
  // Source of truth for each check's status (shown in Bank Information and the Details Check Status column).
  checkReleases: { select: { checkNo: true, status: true } },
  details: {
    include: {
      account: true,
      disbursementType: true,
      party: true,
      responsibilityCenter: true,
      vatTypeTax: true,
      atcTax: true,
      accountsPayableVoucher: { select: { transactionNo: true } },
      requestForPaymentDetail: { select: { requestForPayment: { select: { transactionNo: true } } } },
      cashAdvance: { select: { transactionNo: true } },
      advancesToSupplier: { select: { transactionNo: true } },
      pettyCashReplenishment: { select: { transactionNo: true } },
      revolvingFundReplenishment: { select: { transactionNo: true } },
      journalEntryDetail: { select: { journalEntryHeader: { select: { referenceNo: true } } } },
    },
    orderBy: {
      lineNumber: 'asc' as const,
    },
  },
} satisfies Prisma.DisbursementVoucherInclude;
