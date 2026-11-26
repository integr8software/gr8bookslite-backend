import type { Prisma } from '#gr8neo/prisma/books';

/** Foreign keys a Cash or Disbursement Voucher keeps to the document it was copied from. */
export type PaymentVoucherSourceLinks = {
  accountsPayableVoucherId: bigint | null;
  advancesToSupplierId: bigint | null;
  cashAdvanceId: bigint | null;
  pettyCashReplenishmentId: bigint | null;
  revolvingFundReplenishmentId: bigint | null;
  requestForPaymentId: bigint | null;
};

export const EmptyPaymentVoucherSourceLinks: PaymentVoucherSourceLinks = {
  accountsPayableVoucherId: null,
  advancesToSupplierId: null,
  cashAdvanceId: null,
  pettyCashReplenishmentId: null,
  revolvingFundReplenishmentId: null,
  requestForPaymentId: null,
};

// Copy From labels saved in referenceModule (see each module's *CopySourceLabel).
const AccountsPayableVoucherLabel = 'accounts payable voucher';
const AdvancesToSuppliersLabel = 'advances to suppliers';
const CashAdvanceLabels = ['employee advance', 'cash advance reimbursement'];
const PettyCashReplenishmentLabel = 'petty cash replenishment';
const RevolvingFundReplenishmentLabel = 'revolving fund replenishment';
const RequestForPaymentLabel = 'request for payment';

/**
 * Resolves the copied source document from the saved Copy From module and reference numbers.
 * Only a single matching document in the company is linked; anything else leaves the link empty.
 */
export async function resolvePaymentVoucherSourceLinks(
  tx: Prisma.TransactionClient,
  companyId: number,
  input: { referenceModule?: string | null; referenceNos: Array<string | null | undefined> },
): Promise<PaymentVoucherSourceLinks> {
  const module = input.referenceModule?.trim().toLowerCase();
  const referenceNos = [...new Set(input.referenceNos.map((value) => value?.trim()).filter((value): value is string => Boolean(value)))];
  if (!module || referenceNos.length === 0) return EmptyPaymentVoucherSourceLinks;

  const transactionNo = { in: referenceNos, mode: 'insensitive' as const };
  const single = <T>(rows: T[]) => (rows.length === 1 ? rows[0] : null);

  if (module === AccountsPayableVoucherLabel) {
    const source = single(await tx.accountsPayableVoucher.findMany({ where: { companyId, deletedAt: null, transactionNo }, select: { apvId: true }, take: 2 }));
    return { ...EmptyPaymentVoucherSourceLinks, accountsPayableVoucherId: source?.apvId ?? null };
  }
  if (module === AdvancesToSuppliersLabel) {
    const source = single(await tx.advancesToSupplier.findMany({ where: { companyId, deletedAt: null, transactionNo }, select: { id: true }, take: 2 }));
    return { ...EmptyPaymentVoucherSourceLinks, advancesToSupplierId: source?.id ?? null };
  }
  if (CashAdvanceLabels.includes(module)) {
    const source = single(await tx.cashAdvance.findMany({ where: { companyId, deletedAt: null, transactionNo }, select: { id: true }, take: 2 }));
    return { ...EmptyPaymentVoucherSourceLinks, cashAdvanceId: source?.id ?? null };
  }
  if (module === PettyCashReplenishmentLabel) {
    const source = single(await tx.pettyCashReplenishment.findMany({ where: { companyId, deletedAt: null, transactionNo }, select: { id: true }, take: 2 }));
    return { ...EmptyPaymentVoucherSourceLinks, pettyCashReplenishmentId: source?.id ?? null };
  }
  if (module === RevolvingFundReplenishmentLabel) {
    const source = single(
      await tx.revolvingFundReplenishment.findMany({ where: { companyId, deletedAt: null, transactionNo }, select: { id: true }, take: 2 }),
    );
    return { ...EmptyPaymentVoucherSourceLinks, revolvingFundReplenishmentId: source?.id ?? null };
  }
  if (module === RequestForPaymentLabel) {
    const source = single(await tx.requestForPayment.findMany({ where: { companyId, deletedAt: null, transactionNo }, select: { id: true }, take: 2 }));
    return { ...EmptyPaymentVoucherSourceLinks, requestForPaymentId: source?.id ?? null };
  }
  return EmptyPaymentVoucherSourceLinks;
}
