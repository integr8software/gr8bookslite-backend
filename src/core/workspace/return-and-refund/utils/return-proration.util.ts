// Suggested refund for returning an add-on or subscription: the unused share of the paid period, capped at the refundable balance.
export function suggestReturnAmountInCents(input: {
  refundableInCents: number;
  amountInCents: number;
  periodStartAt: Date | null;
  periodEndAt: Date | null;
  now: Date;
}): number {
  const { refundableInCents, amountInCents, periodStartAt, periodEndAt, now } = input;
  if (!periodStartAt || !periodEndAt) return refundableInCents;

  const totalMs = periodEndAt.getTime() - periodStartAt.getTime();
  if (totalMs <= 0) return 0;

  const remainingMs = periodEndAt.getTime() - Math.max(now.getTime(), periodStartAt.getTime());
  const suggested = Math.round((amountInCents * remainingMs) / totalMs);
  return Math.min(Math.max(suggested, 0), refundableInCents);
}
