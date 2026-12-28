export type StatementLine = { row: number; date: string; reference: string; debit: number; credit: number };
export type DepositCandidate = { id: string; depositNo: string; depositSlipNo: string | null; amount: number };
export type DepositMatch = { row: number; status: 'CLEARED' | 'REVIEW' | 'UNMATCHED' | 'UNSUPPORTED'; depositId: string | null };

const ref = (value: string) => value.normalize('NFKC').trim().toUpperCase().replace(/\s+/g, ' ');
const cents = (value: number) => Math.round(value * 100);

export function matchBankStatementDeposits(lines: StatementLine[], deposits: DepositCandidate[]): DepositMatch[] {
  const initial = lines.map((line): DepositMatch => {
    if (line.debit > 0) return { row: line.row, status: 'UNSUPPORTED', depositId: null };
    if (!ref(line.reference)) return { row: line.row, status: 'UNMATCHED', depositId: null };
    const candidates = deposits.filter(
      (deposit) =>
        cents(deposit.amount) === cents(line.credit) && [deposit.depositSlipNo, deposit.depositNo].some((value) => value && ref(value) === ref(line.reference)),
    );
    if (candidates.length === 0) return { row: line.row, status: 'UNMATCHED', depositId: null };
    if (candidates.length > 1) return { row: line.row, status: 'REVIEW', depositId: null };
    return { row: line.row, status: 'CLEARED', depositId: candidates[0].id };
  });
  const sourceUseCount = new Map<string, number>();
  for (const match of initial) if (match.depositId) sourceUseCount.set(match.depositId, (sourceUseCount.get(match.depositId) ?? 0) + 1);
  return initial.map((match) =>
    match.depositId && (sourceUseCount.get(match.depositId) ?? 0) > 1 ? { row: match.row, status: 'REVIEW', depositId: null } : match,
  );
}
