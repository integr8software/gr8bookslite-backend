import { roundMoney } from '../../../../common/utils/money.util';

/** One check issued by a Disbursement Voucher. */
export type DisbursementVoucherCheck = {
  checkNo: string;
  checkDate: string | null;
  bankName: string;
  payee: string;
  amount: number;
};

type CheckSourceDetail = {
  accountId: bigint | null;
  checkNo: string | null;
  checkDate: Date | null;
  credit: unknown;
  debit: unknown;
  netPayableAmount: unknown;
  partyNameSnapshot: string | null;
};

type CheckSourceVoucher = {
  amount: unknown;
  documentDate: Date;
  creditAccountId: bigint | null;
  partyNameSnapshot: string;
  paymentDetails: unknown;
  details: CheckSourceDetail[];
};

const toDateText = (value: Date | null | undefined) => (value ? value.toISOString().slice(0, 10) : null);
const toText = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const toNumber = (value: unknown) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};
export const normalizeCheckNo = (value: string) => value.trim().toUpperCase();

/**
 * Lists the checks a Disbursement Voucher issued.
 * - Single check: the check lives in the header `paymentDetails` (checkNo, checkDate, bankName, payee); its amount is the DV amount.
 * - Multi-check (`paymentDetails.isMultiCheckNumber`): each check number on the detail lines is one check. Its amount is the
 *   credit to the DV bank account on lines with that number; when no bank line carries it, the net payable of the debit lines.
 */
export function listDisbursementVoucherChecks(voucher: CheckSourceVoucher): DisbursementVoucherCheck[] {
  const details = (voucher.paymentDetails && typeof voucher.paymentDetails === 'object' ? voucher.paymentDetails : {}) as Record<string, unknown>;
  const bankName = toText(details.bankName);
  const headerPayee = toText(details.payee) || voucher.partyNameSnapshot;
  const isMultiCheck = details.isMultiCheckNumber === true || details.isMultiCheckNumber === 'true';

  if (!isMultiCheck) {
    const checkNo = toText(details.checkNo);
    if (!checkNo) return [];
    return [
      {
        checkNo,
        checkDate: toText(details.checkDate) || toDateText(voucher.documentDate),
        bankName,
        payee: headerPayee,
        amount: roundMoney(toNumber(voucher.amount)),
      },
    ];
  }

  const groups = new Map<string, { checkNo: string; checkDate: Date | null; payee: string; bankCredit: number; netPayable: number }>();
  for (const line of voucher.details) {
    const checkNo = toText(line.checkNo);
    if (!checkNo) continue;
    const key = normalizeCheckNo(checkNo);
    const group = groups.get(key) ?? { checkNo, checkDate: null, payee: '', bankCredit: 0, netPayable: 0 };
    group.checkDate ??= line.checkDate;
    const isBankLine = voucher.creditAccountId !== null && line.accountId === voucher.creditAccountId;
    if (isBankLine) {
      group.bankCredit = roundMoney(group.bankCredit + toNumber(line.credit));
    } else if (toNumber(line.debit) > 0) {
      group.netPayable = roundMoney(group.netPayable + toNumber(line.netPayableAmount));
      group.payee ||= line.partyNameSnapshot ?? '';
    }
    groups.set(key, group);
  }

  return [...groups.values()].map((group) => ({
    checkNo: group.checkNo,
    checkDate: toDateText(group.checkDate) ?? toDateText(voucher.documentDate),
    bankName,
    payee: group.payee || headerPayee,
    amount: group.bankCredit > 0 ? group.bankCredit : group.netPayable,
  }));
}
