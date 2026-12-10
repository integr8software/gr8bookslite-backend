/** A deposit consumes one posted cash debit, never a receipt already posted directly to a bank. */
export function selectCashReceiptDebit(
  lines: Array<{ accountId: bigint | null; debit: { toString(): string }; credit: { toString(): string } }>,
  cashAccountIds: ReadonlySet<string>,
) {
  const cashLines = lines.filter(
    (line) => line.accountId && cashAccountIds.has(line.accountId.toString()) && (Number(line.debit) !== 0 || Number(line.credit) !== 0),
  );
  if (cashLines.length !== 1 || !cashLines[0].accountId) return null;
  const line = cashLines[0];
  const accountId = line.accountId;
  if (!accountId) return null;
  const amount = Number(line.debit);
  if (amount <= 0 || Number(line.credit) !== 0) return null;
  return { accountId, amount };
}
