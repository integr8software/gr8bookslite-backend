export type RequestForPaymentAtcTreatment = 'Inclusive' | 'Gross Up' | 'None';

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * Line amounts for a Request for Payment. Mirrors the frontend preview shared with
 * Petty Cash Voucher (`calculateDisbursementLineTaxFields` with
 * `calculateAtcTreatmentAmounts`) so saved totals equal what the screen showed:
 * - the entered amount includes VAT at any rate above zero: net of VAT = gross / (1 + rate);
 * - EWT is taken on the net of VAT;
 * - Gross Up grosses the entered amount so gross minus EWT equals the entered amount.
 */
export function calculateRequestForPaymentLineAmounts(enteredAmount: number, vatPercent: number, atcPercent: number, treatment: RequestForPaymentAtcTreatment) {
  const amount = round(enteredAmount);
  const rate = Math.max(0, atcPercent) / 100;
  const vatDivisor = vatPercent > 0 ? 1 + vatPercent / 100 : 1;
  const withholdingFraction = rate / vatDivisor;
  let grossAmount = round(treatment === 'Gross Up' && withholdingFraction < 1 ? amount / (1 - withholdingFraction) : amount);
  let atcAmount = treatment === 'None' ? 0 : round((grossAmount / vatDivisor) * rate);
  if (treatment === 'Gross Up') {
    for (let attempt = 0; attempt < 4 && Math.round((grossAmount - atcAmount) * 100) !== Math.round(amount * 100); attempt += 1) {
      grossAmount = round(amount + atcAmount);
      atcAmount = round((grossAmount / vatDivisor) * rate);
    }
  }
  const vatAmount = round(((grossAmount / vatDivisor) * vatPercent) / 100);
  return {
    grossAmount,
    vatAmount,
    netOfVatAmount: round(Math.max(grossAmount - vatAmount, 0)),
    atcAmount,
    totalAmount: round(grossAmount - atcAmount),
  };
}
