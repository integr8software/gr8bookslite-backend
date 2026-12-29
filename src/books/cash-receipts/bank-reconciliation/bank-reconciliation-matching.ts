export type StatementLine = { row: number; date: string; reference: string; debit: number; credit: number };
export type DepositCandidate = { id: string; depositNo: string; depositSlipNo: string | null; amount: number; date: string };
export type DepositMatch = {
  row: number;
  status: 'CLEARED' | 'REVIEW' | 'UNMATCHED' | 'UNSUPPORTED';
  depositId: string | null;
  suggestedDepositId?: string;
};

const ref = (value: string) => value.normalize('NFKC').trim().toUpperCase().replace(/\s+/g, ' ');
const cents = (value: number) => Math.round(value * 100);
const suggestionDateWindowDays = 3;
const dateDistance = (first: string, second: string) => {
  const firstTime = Date.parse(`${first.slice(0, 10)}T00:00:00Z`);
  const secondTime = Date.parse(`${second.slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(firstTime) && Number.isFinite(secondTime) ? Math.abs(firstTime - secondTime) / 86_400_000 : Number.POSITIVE_INFINITY;
};

export function matchBankStatementDeposits(lines: StatementLine[], deposits: DepositCandidate[]): DepositMatch[] {
  const initial = lines.map((line): DepositMatch => {
    if (line.debit > 0) return { row: line.row, status: 'UNSUPPORTED', depositId: null };
    const amountMatches = deposits.filter((deposit) => cents(deposit.amount) === cents(line.credit));
    const reference = ref(line.reference);
    const exactCandidates = reference
      ? amountMatches.filter((deposit) => [deposit.depositSlipNo, deposit.depositNo].some((value) => value && ref(value) === reference))
      : [];
    if (exactCandidates.length > 1) return { row: line.row, status: 'REVIEW', depositId: null };
    if (exactCandidates.length === 1) return { row: line.row, status: 'CLEARED', depositId: exactCandidates[0].id };
    const nearbyCandidates = amountMatches.filter((deposit) => dateDistance(deposit.date, line.date) <= suggestionDateWindowDays);
    if (nearbyCandidates.length === 1) return { row: line.row, status: 'REVIEW', depositId: null, suggestedDepositId: nearbyCandidates[0].id };
    if (nearbyCandidates.length > 1) return { row: line.row, status: 'REVIEW', depositId: null };
    return { row: line.row, status: 'UNMATCHED', depositId: null };
  });
  const exactUseCount = new Map<string, number>();
  const suggestedUseCount = new Map<string, number>();
  const exactIds = new Set(initial.filter((match) => match.status === 'CLEARED' && match.depositId).map((match) => match.depositId!));
  for (const match of initial) {
    if (match.status === 'CLEARED' && match.depositId) exactUseCount.set(match.depositId, (exactUseCount.get(match.depositId) ?? 0) + 1);
    if (match.suggestedDepositId && !exactIds.has(match.suggestedDepositId)) {
      suggestedUseCount.set(match.suggestedDepositId, (suggestedUseCount.get(match.suggestedDepositId) ?? 0) + 1);
    }
  }
  return initial.map((match) =>
    (match.status === 'CLEARED' && match.depositId && (exactUseCount.get(match.depositId) ?? 0) > 1) ||
    (match.suggestedDepositId && (exactIds.has(match.suggestedDepositId) || (suggestedUseCount.get(match.suggestedDepositId) ?? 0) > 1))
      ? { row: match.row, status: 'REVIEW', depositId: null }
      : match,
  );
}
