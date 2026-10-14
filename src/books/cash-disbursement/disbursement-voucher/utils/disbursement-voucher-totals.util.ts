export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function amountsMatch(left: number, right: number, epsilon = 0.01): boolean {
  return Math.abs(roundCurrency(left) - roundCurrency(right)) <= epsilon;
}

export type DisbursementVoucherDetailTotals = {
  credit: number;
  debit: number;
  netPayableAmount: number;
  atcAmount: number;
  grossAmount: number;
  netOfVatAmount: number;
  vatAmount: number;
};

export function getDisbursementVoucherDetailTotals(
  details: Array<{
    amount?: number;
    debit?: number;
    credit?: number;
    grossAmount?: number;
    netOfVatAmount?: number;
    netPayableAmount?: number;
    vatAmount?: number;
    atcAmount?: number;
  }>,
): DisbursementVoucherDetailTotals {
  let credit = 0;
  let debit = 0;
  let netPayableAmount = 0;
  let atcAmount = 0;
  let grossAmount = 0;
  let netOfVatAmount = 0;
  let vatAmount = 0;

  for (const detail of details) {
    const gross = Number(detail.grossAmount ?? detail.amount ?? detail.debit ?? 0);
    const net = Number(detail.netOfVatAmount ?? gross);
    const disburse = Number(detail.netPayableAmount ?? detail.amount ?? detail.debit ?? 0);
    const dDebit = Number(detail.debit ?? 0);
    const dCredit = Number(detail.credit ?? 0);
    const vat = Number(detail.vatAmount ?? 0);
    const ewt = Number(detail.atcAmount ?? 0);

    credit += dCredit;
    debit += dDebit;
    netPayableAmount += disburse;
    atcAmount += ewt;
    grossAmount += gross;
    netOfVatAmount += net;
    vatAmount += vat;
  }

  return {
    credit: roundCurrency(credit),
    debit: roundCurrency(debit),
    netPayableAmount: roundCurrency(netPayableAmount),
    atcAmount: roundCurrency(atcAmount),
    grossAmount: roundCurrency(grossAmount),
    netOfVatAmount: roundCurrency(netOfVatAmount),
    vatAmount: roundCurrency(vatAmount),
  };
}

export type JournalEntryTotals = {
  credit: number;
  debit: number;
};

export function getJournalEntryTotals(
  journalEntries: Array<{
    credit?: number;
    debit?: number;
  }>,
): JournalEntryTotals {
  let credit = 0;
  let debit = 0;

  for (const entry of journalEntries) {
    credit += Number(entry.credit || 0);
    debit += Number(entry.debit || 0);
  }

  return {
    credit: roundCurrency(credit),
    debit: roundCurrency(debit),
  };
}
