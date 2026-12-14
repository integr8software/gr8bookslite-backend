import { BadRequestException } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, Matches } from 'class-validator';
import type { Prisma } from '#gr8neo/prisma/books';

/**
 * Document referencing standard (decision 2026-11-26): a Cash or Disbursement Voucher line links the source it
 * consumes through one typed foreign key. The voucher's Copy From module is derived from those keys (or from the
 * Cash Advance reimbursement settlement link); it is never stored as text.
 */
export const PaymentVoucherSourceModules = [
  'ACCOUNTS_PAYABLE_VOUCHER',
  'REQUEST_FOR_PAYMENT',
  'EMPLOYEE_ADVANCE',
  'CASH_ADVANCE_REIMBURSEMENT',
  'ADVANCES_TO_SUPPLIERS',
  'PETTY_CASH_REPLENISHMENT',
  'REVOLVING_FUND_REPLENISHMENT',
  'JOURNAL_VOUCHER',
  'FUND',
] as const;
export type PaymentVoucherSourceModule = (typeof PaymentVoucherSourceModules)[number];

/** Display label for each Copy From module (screens, printed forms and reports). */
export const PaymentVoucherSourceModuleLabels: Record<PaymentVoucherSourceModule, string> = {
  ACCOUNTS_PAYABLE_VOUCHER: 'Accounts Payable Voucher',
  REQUEST_FOR_PAYMENT: 'Request for Payment',
  EMPLOYEE_ADVANCE: 'Employee Advance',
  CASH_ADVANCE_REIMBURSEMENT: 'Cash Advance Reimbursement',
  ADVANCES_TO_SUPPLIERS: 'Advances to Suppliers',
  PETTY_CASH_REPLENISHMENT: 'Petty Cash Replenishment',
  REVOLVING_FUND_REPLENISHMENT: 'Revolving Fund Replenishment',
  JOURNAL_VOUCHER: 'Journal Voucher',
  FUND: 'Fund Establishment / Increase',
};

/** Line columns that link a consumed source, in the order they are checked. */
export const PaymentVoucherLineSourceKeys = [
  'accountsPayableVoucherId',
  'requestForPaymentDetailId',
  'cashAdvanceId',
  'advancesToSupplierId',
  'pettyCashReplenishmentId',
  'revolvingFundReplenishmentId',
  'journalEntryDetailId',
] as const;
export type PaymentVoucherLineSourceKey = (typeof PaymentVoucherLineSourceKeys)[number];
// Compile-time guard: every source key must be a real CV and DV line column (they are spread into Prisma writes).
type LineSourceColumns = keyof Prisma.CashVoucherDetailUncheckedCreateInput & keyof Prisma.DisbursementVoucherDetailUncheckedCreateInput;
const lineSourceKeysAreColumns: PaymentVoucherLineSourceKey extends LineSourceColumns ? true : never = true;
void lineSourceKeysAreColumns;

const ModuleByLineSourceKey: Record<PaymentVoucherLineSourceKey, PaymentVoucherSourceModule> = {
  accountsPayableVoucherId: 'ACCOUNTS_PAYABLE_VOUCHER',
  requestForPaymentDetailId: 'REQUEST_FOR_PAYMENT',
  cashAdvanceId: 'EMPLOYEE_ADVANCE',
  advancesToSupplierId: 'ADVANCES_TO_SUPPLIERS',
  pettyCashReplenishmentId: 'PETTY_CASH_REPLENISHMENT',
  revolvingFundReplenishmentId: 'REVOLVING_FUND_REPLENISHMENT',
  journalEntryDetailId: 'JOURNAL_VOUCHER',
};

export type PaymentVoucherLineSource = Record<PaymentVoucherLineSourceKey, bigint | null>;
export type PaymentVoucherLineSourceInput = Partial<Record<PaymentVoucherLineSourceKey, string | null>>;
type StoredLineSource = Partial<Record<PaymentVoucherLineSourceKey, bigint | null>>;

export const EmptyPaymentVoucherLineSource: PaymentVoucherLineSource = {
  accountsPayableVoucherId: null,
  requestForPaymentDetailId: null,
  cashAdvanceId: null,
  advancesToSupplierId: null,
  pettyCashReplenishmentId: null,
  revolvingFundReplenishmentId: null,
  journalEntryDetailId: null,
};

const PositiveId = /^[1-9]\d*$/;

/** Typed source ids a voucher line request may carry. At most one is set. */
export class PaymentVoucherLineSourceDto {
  @ApiPropertyOptional({ description: 'Copied Accounts Payable Voucher ID (APV balances are kept per voucher)', example: '12', type: String, nullable: true })
  @IsOptional()
  @Matches(PositiveId)
  accountsPayableVoucherId?: string | null;

  @ApiPropertyOptional({ description: 'Copied Request for Payment line ID', example: '12', type: String, nullable: true })
  @IsOptional()
  @Matches(PositiveId)
  requestForPaymentDetailId?: string | null;

  @ApiPropertyOptional({ description: 'Released Cash Advance ID (Employee Advance Copy From)', example: '12', type: String, nullable: true })
  @IsOptional()
  @Matches(PositiveId)
  cashAdvanceId?: string | null;

  @ApiPropertyOptional({ description: 'Copied Advances to Supplier ID', example: '12', type: String, nullable: true })
  @IsOptional()
  @Matches(PositiveId)
  advancesToSupplierId?: string | null;

  @ApiPropertyOptional({ description: 'Copied Petty Cash Replenishment ID', example: '12', type: String, nullable: true })
  @IsOptional()
  @Matches(PositiveId)
  pettyCashReplenishmentId?: string | null;

  @ApiPropertyOptional({ description: 'Copied Revolving Fund Replenishment ID', example: '12', type: String, nullable: true })
  @IsOptional()
  @Matches(PositiveId)
  revolvingFundReplenishmentId?: string | null;

  @ApiPropertyOptional({ description: 'Copied Journal Voucher GL line ID (journal entry detail)', example: '12', type: String, nullable: true })
  @IsOptional()
  @Matches(PositiveId)
  journalEntryDetailId?: string | null;
}

/** Parses a request line's typed source ids. Rejects a line that names more than one source. */
export function parsePaymentVoucherLineSource(line: PaymentVoucherLineSourceInput | null | undefined): PaymentVoucherLineSource {
  const source = { ...EmptyPaymentVoucherLineSource };
  let count = 0;
  for (const key of PaymentVoucherLineSourceKeys) {
    const value = line?.[key]?.toString().trim();
    if (!value) continue;
    if (!PositiveId.test(value)) throw new BadRequestException(`${key} must be a positive ID.`);
    source[key] = BigInt(value);
    count += 1;
  }
  if (count > 1) throw new BadRequestException('A voucher line can copy from one source only.');
  return source;
}

/** Source ids of a saved voucher line. */
export function pickPaymentVoucherLineSource(line: StoredLineSource): PaymentVoucherLineSource {
  return Object.fromEntries(PaymentVoucherLineSourceKeys.map((key) => [key, line[key] ?? null])) as PaymentVoucherLineSource;
}

export function getPaymentVoucherLineSourceModule(line: StoredLineSource): PaymentVoucherSourceModule | null {
  const key = PaymentVoucherLineSourceKeys.find((candidate) => line[candidate] != null);
  return key ? ModuleByLineSourceKey[key] : null;
}

/**
 * The voucher's Copy From module, from its lines (and the reimbursement settlement link).
 * One voucher copies from one module; mixing modules is rejected on save.
 */
export function resolvePaymentVoucherSourceModule(
  lines: StoredLineSource[],
  cashAdvanceReimbursementId?: bigint | null,
  fundId?: bigint | null,
): PaymentVoucherSourceModule | null {
  const modules = new Set(lines.map(getPaymentVoucherLineSourceModule).filter((module): module is PaymentVoucherSourceModule => module !== null));
  // Copy From Fund (establishment or increase) is a header link, like the Cash Advance reimbursement.
  if (fundId) {
    if (modules.size > 0 || cashAdvanceReimbursementId) throw new BadRequestException('A fund payment cannot also copy from another source.');
    return 'FUND';
  }
  if (cashAdvanceReimbursementId) {
    if (modules.size > 0) throw new BadRequestException('A Cash Advance reimbursement cannot also copy lines from another source.');
    return 'CASH_ADVANCE_REIMBURSEMENT';
  }
  if (modules.size > 1) throw new BadRequestException('A voucher can copy from one source module only.');
  return modules.values().next().value ?? null;
}

/** Read-side Copy From module of a saved voucher (never throws; save already rejects mixed modules). */
export function derivePaymentVoucherSourceModule(
  lines: StoredLineSource[],
  cashAdvanceReimbursementId?: bigint | null,
  fundId?: bigint | null,
): PaymentVoucherSourceModule | null {
  if (fundId) return 'FUND';
  if (cashAdvanceReimbursementId) return 'CASH_ADVANCE_REIMBURSEMENT';
  for (const line of lines) {
    const module = getPaymentVoucherLineSourceModule(line);
    if (module) return module;
  }
  return null;
}

/** Response values for a saved line's source ids. */
export function toPaymentVoucherLineSourceResponse(line: StoredLineSource): Record<PaymentVoucherLineSourceKey, string | null> {
  return Object.fromEntries(PaymentVoucherLineSourceKeys.map((key) => [key, line[key]?.toString() ?? null])) as Record<
    PaymentVoucherLineSourceKey,
    string | null
  >;
}

/** Header origin links (display and filtering only), derived from the lines. Set only when one source document is copied. */
export type PaymentVoucherSourceLinks = {
  accountsPayableVoucherId: bigint | null;
  advancesToSupplierId: bigint | null;
  cashAdvanceId: bigint | null;
  pettyCashReplenishmentId: bigint | null;
  revolvingFundReplenishmentId: bigint | null;
  requestForPaymentId: bigint | null;
};

const single = (ids: Array<bigint | null | undefined>) => {
  const unique = [...new Set(ids.filter((id): id is bigint => id != null).map((id) => id.toString()))];
  return unique.length === 1 ? BigInt(unique[0]) : null;
};

export async function resolvePaymentVoucherSourceLinks(
  tx: Pick<Prisma.TransactionClient, 'requestForPaymentDetail'>,
  companyId: number,
  lines: PaymentVoucherLineSource[],
  cashAdvanceReimbursementId?: bigint | null,
): Promise<PaymentVoucherSourceLinks> {
  const rfpDetailIds = lines.flatMap((line) => (line.requestForPaymentDetailId ? [line.requestForPaymentDetailId] : []));
  const rfpDetails = rfpDetailIds.length
    ? await tx.requestForPaymentDetail.findMany({ where: { id: { in: rfpDetailIds }, companyId }, select: { requestForPaymentId: true } })
    : [];
  return {
    accountsPayableVoucherId: single(lines.map((line) => line.accountsPayableVoucherId)),
    advancesToSupplierId: single(lines.map((line) => line.advancesToSupplierId)),
    cashAdvanceId: cashAdvanceReimbursementId ?? single(lines.map((line) => line.cashAdvanceId)),
    pettyCashReplenishmentId: single(lines.map((line) => line.pettyCashReplenishmentId)),
    revolvingFundReplenishmentId: single(lines.map((line) => line.revolvingFundReplenishmentId)),
    requestForPaymentId: single(rfpDetails.map((detail) => detail.requestForPaymentId)),
  };
}

/** Source ids on a saved voucher line (response). */
export class PaymentVoucherLineSourceResponseDto {
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Number of the linked source document (derived from the line link, not stored)',
    example: 'APV-2026-000001',
  })
  sourceReferenceNo?: string | null;

  @ApiPropertyOptional({ description: 'Copied Accounts Payable Voucher ID (APV balances are kept per voucher)', type: String, nullable: true })
  accountsPayableVoucherId?: string | null;

  @ApiPropertyOptional({ description: 'Copied Request for Payment line ID', type: String, nullable: true })
  requestForPaymentDetailId?: string | null;

  @ApiPropertyOptional({ description: 'Released Cash Advance ID', type: String, nullable: true })
  cashAdvanceId?: string | null;

  @ApiPropertyOptional({ description: 'Copied Advances to Supplier ID', type: String, nullable: true })
  advancesToSupplierId?: string | null;

  @ApiPropertyOptional({ description: 'Copied Petty Cash Replenishment ID', type: String, nullable: true })
  pettyCashReplenishmentId?: string | null;

  @ApiPropertyOptional({ description: 'Copied Revolving Fund Replenishment ID', type: String, nullable: true })
  revolvingFundReplenishmentId?: string | null;

  @ApiPropertyOptional({ description: 'Copied Journal Voucher GL line ID (journal entry detail)', type: String, nullable: true })
  journalEntryDetailId?: string | null;
}

type LinkedSourceNumbers = {
  accountsPayableVoucher?: { transactionNo: string } | null;
  requestForPaymentDetail?: { requestForPayment: { transactionNo: string } } | null;
  cashAdvance?: { transactionNo: string } | null;
  advancesToSupplier?: { transactionNo: string } | null;
  pettyCashReplenishment?: { transactionNo: string } | null;
  revolvingFundReplenishment?: { transactionNo: string } | null;
  journalEntryDetail?: { journalEntryHeader: { referenceNo: string | null } } | null;
};

/** The linked source document's number, shown as the line's Ref ID (there is no stored line reference text). */
export function getPaymentVoucherLineSourceReferenceNo(line: LinkedSourceNumbers): string | null {
  return (
    line.accountsPayableVoucher?.transactionNo ??
    line.requestForPaymentDetail?.requestForPayment.transactionNo ??
    line.cashAdvance?.transactionNo ??
    line.advancesToSupplier?.transactionNo ??
    line.pettyCashReplenishment?.transactionNo ??
    line.revolvingFundReplenishment?.transactionNo ??
    line.journalEntryDetail?.journalEntryHeader.referenceNo ??
    null
  );
}

/** Kind of a line the CV/DV form generated from a source row, read from its `auto-<kind>-` id; null for user rows. */
export function getGeneratedLineKind(id: string | null | undefined) {
  return /^auto-(input-vat|ewt|payment-credit|credit)-/.exec(id ?? '')?.[1] ?? null;
}
