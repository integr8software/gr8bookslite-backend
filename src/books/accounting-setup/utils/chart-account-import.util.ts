import { AccountNature, ChartAccountLevel, ChartAccountStatus, ChartAccountType } from '#gr8neo/prisma/books';
import { assertCanCreateAccountLevel } from '../../financial-setup/chart-of-accounts/utils/chart-account-code.util';

export const ChartAccountImportMaxRows = 2000;

export type ChartAccountImportRow = {
  rowNumber: number;
  accountCode?: string;
  accountTitle?: string;
  parentAccountCode?: string;
  accountLevel?: string;
  accountType?: string;
  accountNature?: string;
  statementSection?: string;
  reportAlias?: string;
  isPostingAccount?: string | boolean;
  contraAccount?: string | boolean;
  showTotal?: string | boolean;
  /** ACTIVE or INACTIVE. Blank: ACTIVE. */
  status?: string;
};

export type ValidChartAccountImportRow = {
  rowNumber: number;
  depth: number;
  accountCode: string;
  accountTitle: string;
  parentAccountCode: string | null;
  accountLevel: ChartAccountLevel;
  accountType: ChartAccountType;
  accountNature: AccountNature;
  statementSection: string | null;
  reportAlias: string | null;
  isPostingAccount: boolean;
  contraAccount: boolean;
  showTotal: boolean;
  status: ChartAccountStatus;
};

export type ChartAccountImportFailure = { row: number; message: string };

const BooleanValues: Record<string, boolean> = { true: true, yes: true, y: true, '1': true, false: false, no: false, n: false, '0': false };

/**
 * Checks an uploaded chart against the Chart of Accounts rules. Codes are kept as uploaded.
 * Returns rows ordered parents first, or every problem with its spreadsheet row number.
 */
export function validateChartAccountImport(rows: ChartAccountImportRow[]) {
  const failures: ChartAccountImportFailure[] = [];
  const fail = (row: number, message: string) => failures.push({ row, message });
  const parsed: Omit<ValidChartAccountImportRow, 'depth'>[] = [];
  const rowByCode = new Map<string, number>();

  for (const row of rows) {
    const accountCode = row.accountCode?.trim() ?? '';
    const accountTitle = row.accountTitle?.trim() ?? '';
    const reportAlias = row.reportAlias?.trim() ?? '';
    const accountLevel = parseEnum(ChartAccountLevel, row.accountLevel);
    const accountType = parseEnum(ChartAccountType, row.accountType);
    const accountNature = parseEnum(AccountNature, row.accountNature);
    const posting = parseBoolean(row.isPostingAccount);
    const contra = parseBoolean(row.contraAccount);
    const total = parseBoolean(row.showTotal);
    const status = row.status?.trim() ? parseEnum(ChartAccountStatus, row.status) : ChartAccountStatus.ACTIVE;
    const before = failures.length;

    if (!accountCode) fail(row.rowNumber, 'Account Code is required.');
    else if (accountCode.length > 20) fail(row.rowNumber, 'Account Code must be 20 characters or fewer.');
    else if (rowByCode.has(accountCode)) fail(row.rowNumber, `Account Code ${accountCode} is already used on row ${rowByCode.get(accountCode)}.`);
    if (!accountTitle) fail(row.rowNumber, 'Account Title is required.');
    else if (accountTitle.length > 250) fail(row.rowNumber, 'Account Title must be 250 characters or fewer.');
    if (reportAlias.length > 250) fail(row.rowNumber, 'Report Alias must be 250 characters or fewer.');
    if (!accountLevel) fail(row.rowNumber, `Account Level must be one of ${Object.values(ChartAccountLevel).join(', ')}.`);
    if (!accountType) fail(row.rowNumber, `Account Type must be one of ${Object.values(ChartAccountType).join(', ')}.`);
    if (!accountNature) fail(row.rowNumber, `Account Nature must be one of ${Object.values(AccountNature).join(', ')}.`);
    if (posting === undefined || contra === undefined || total === undefined)
      fail(row.rowNumber, 'Use Yes or No for Posting Account, Contra Account and Show Total.');
    if (!status) fail(row.rowNumber, 'Status must be ACTIVE or INACTIVE.');
    if (posting && accountLevel && accountLevel !== ChartAccountLevel.SPECIFIC) fail(row.rowNumber, 'Only Specific accounts can be posting accounts.');

    if (accountCode && !rowByCode.has(accountCode)) rowByCode.set(accountCode, row.rowNumber);
    if (failures.length > before || !accountLevel || !accountType || !accountNature || !status) continue;

    parsed.push({
      rowNumber: row.rowNumber,
      accountCode,
      accountTitle,
      parentAccountCode: row.parentAccountCode?.trim() || null,
      accountLevel,
      accountType,
      accountNature,
      statementSection: row.statementSection?.trim() || null,
      reportAlias: reportAlias || null,
      isPostingAccount: posting ?? accountLevel === ChartAccountLevel.SPECIFIC,
      contraAccount: contra ?? false,
      showTotal: total ?? false,
      status,
    });
  }

  const byCode = new Map(parsed.map((row) => [row.accountCode, row]));
  const depthByCode = new Map<string, number>();
  const depthOf = (row: (typeof parsed)[number], seen: Set<string>): number => {
    if (!row.parentAccountCode) return 0;
    const known = depthByCode.get(row.accountCode);
    if (known !== undefined) return known;
    const parent = byCode.get(row.parentAccountCode);
    if (!parent || seen.has(parent.accountCode)) return -1;
    const parentDepth = depthOf(parent, new Set(seen).add(row.accountCode));
    const depth = parentDepth < 0 ? -1 : parentDepth + 1;
    depthByCode.set(row.accountCode, depth);
    return depth;
  };

  const accounts: ValidChartAccountImportRow[] = [];

  for (const row of parsed) {
    const parent = row.parentAccountCode ? byCode.get(row.parentAccountCode) : null;

    if (row.parentAccountCode && !parent) {
      fail(
        row.rowNumber,
        rowByCode.has(row.parentAccountCode)
          ? `Parent ${row.parentAccountCode} has errors; fix that row first.`
          : `Parent ${row.parentAccountCode} is not in the file.`,
      );
      continue;
    }

    if (parent?.isPostingAccount) {
      fail(row.rowNumber, `Parent ${parent.accountCode} is a posting account and cannot have child accounts.`);
      continue;
    }

    // Same rule as Chart of Accounts maintenance (assertTypeMatchesParent).
    if (parent && parent.accountType !== row.accountType) {
      fail(row.rowNumber, `Account type must match the parent account (${parent.accountType}).`);
      continue;
    }

    // Deactivating an account deactivates its children, so an active child cannot sit under an inactive parent.
    if (parent?.status === ChartAccountStatus.INACTIVE && row.status === ChartAccountStatus.ACTIVE) {
      fail(row.rowNumber, `Parent ${parent.accountCode} is inactive. Set this account to INACTIVE, or make the parent ACTIVE.`);
      continue;
    }

    try {
      assertCanCreateAccountLevel(parent?.accountLevel ?? null, row.accountLevel);
    } catch (error) {
      fail(row.rowNumber, (error as Error).message);
      continue;
    }

    const depth = depthOf(row, new Set());
    if (depth < 0) {
      fail(row.rowNumber, `Account ${row.accountCode} is its own ancestor; check its Parent Account Code.`);
      continue;
    }

    accounts.push({ ...row, depth });
  }

  failures.sort((a, b) => a.row - b.row);
  accounts.sort((a, b) => a.depth - b.depth || a.rowNumber - b.rowNumber);

  return { accounts, failures };
}

function parseEnum<T extends Record<string, string>>(values: T, value?: string): T[keyof T] | undefined {
  // "Sub 1", "sub-1" and "SUB1" all mean SUB1.
  const normalized = value
    ?.trim()
    .toUpperCase()
    .replace(/[\s_-]+/g, '');
  return Object.values(values).find((item) => item.replace(/_/g, '') === normalized) as T[keyof T] | undefined;
}

/** Blank means "use the default"; undefined means the value is not a yes/no. */
function parseBoolean(value?: string | boolean): boolean | null | undefined {
  if (typeof value === 'boolean') return value;
  const normalized = String(value ?? '')
    .trim()
    .toLowerCase();
  return normalized === '' ? null : Object.hasOwn(BooleanValues, normalized) ? BooleanValues[normalized] : undefined;
}
