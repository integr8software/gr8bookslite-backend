import { AccountNature, ChartAccountLevel, ChartAccountType } from '#gr8neo/prisma/books';
import type { ChartAccountImportRow } from './chart-account-import.util';

export type WorkbookRow = { rowNumber: number; cells: Record<string, string> };
export type ChartWorkbookMapping = { columns: Record<string, string>; values: Record<string, Record<string, string>> };

const SubLevels = [ChartAccountLevel.SUB1, ChartAccountLevel.SUB2, ChartAccountLevel.SUB3];
const DebitTypes: string[] = [ChartAccountType.ASSET, ChartAccountType.EXPENSE];
const YesValues = ['yes', 'y', 'true', '1'];

/**
 * Turns rows of any chart sheet into import rows using the sheet mapping.
 * Without a parent column, each account's parent is the deepest grouping account whose code, with trailing zeros removed,
 * starts the account's code (1110010 sits under 1110000, which sits under 1100000), and levels follow that tree.
 */
export function transformChartWorkbookRows(rows: WorkbookRow[], givenMapping: ChartWorkbookMapping): ChartAccountImportRow[] {
  const titleColumns = findTitleColumns(rows, givenMapping);
  // A level column inside the title columns (AccountType: only top rows fill it) is no level; the code tree gives levels instead.
  const mapping =
    titleColumns && titleColumns.includes(givenMapping.columns.accountLevel ?? '')
      ? { ...givenMapping, columns: Object.fromEntries(Object.entries(givenMapping.columns).filter(([field]) => field !== 'accountLevel')) }
      : givenMapping;
  const read = (row: WorkbookRow, field: string) => {
    if (field === 'accountTitle' && titleColumns) return titleColumns.map((header) => (row.cells[header] ?? '').trim()).find(Boolean) ?? '';
    const header = mapping.columns[field];
    const raw = header ? (row.cells[header] ?? '').trim() : '';
    return mapping.values[field]?.[raw] ?? raw;
  };

  const accounts = rows
    .map((row) => ({
      rowNumber: row.rowNumber,
      accountCode: read(row, 'accountCode'),
      accountTitle: read(row, 'accountTitle'),
      parentAccountCode: read(row, 'parentAccountCode'),
      accountLevel: read(row, 'accountLevel'),
      accountType: read(row, 'accountType'),
      accountNature: read(row, 'accountNature'),
      statementSection: read(row, 'statementSection'),
      reportAlias: read(row, 'reportAlias'),
      isPostingAccount: read(row, 'isPostingAccount'),
      contraAccount: read(row, 'contraAccount'),
      showTotal: read(row, 'showTotal'),
      status: read(row, 'status'),
    }))
    .filter((account) => account.accountCode || account.accountTitle);

  const parentGiven = Boolean(mapping.columns.parentAccountCode);
  // The file's own levels are kept only with its own parents; inferred parents need levels that match them.
  if (parentGiven && mapping.columns.accountLevel) return accounts.map(withDefaults);

  const postingKnown = Boolean(mapping.columns.isPostingAccount);
  const isPosting = (account: (typeof accounts)[number]) => YesValues.includes(account.isPostingAccount.toLowerCase());
  const stem = (code: string) => code.replace(/0+$/, '') || code;
  const groups = accounts.filter((account) => account.accountCode && !(postingKnown && isPosting(account)));
  const rank = (account: (typeof accounts)[number]) => (mapping.columns.accountLevel ? LevelRank.indexOf(levelKey(account.accountLevel)) : -1);

  for (const account of parentGiven ? [] : accounts) {
    // A row the file marks as Major stays a top-level account even when its code starts with another major's.
    if (mapping.columns.accountLevel && levelKey(account.accountLevel) === ChartAccountLevel.MAJOR) {
      account.parentAccountCode = '';
      continue;
    }
    const own = stem(account.accountCode);
    const prefixes = groups
      .filter((group) => group !== account && stem(group.accountCode).length < own.length && account.accountCode.startsWith(stem(group.accountCode)))
      .sort((a, b) => stem(b.accountCode).length - stem(a.accountCode).length);
    // With the file's levels, a group at a lower level cannot hold the row ("Account Sub Type" 1118000 is not under the Category
    // 1110000). Same-level groups stay possible: old exports reuse one level name for nested groups. Else the deepest prefix is kept.
    const parent = (rank(account) > 0 ? prefixes.find((group) => rank(group) >= 0 && rank(group) <= rank(account)) : undefined) ?? prefixes[0];
    account.parentAccountCode = parent?.accountCode ?? '';
  }

  const byCode = new Map(accounts.map((account) => [account.accountCode, account]));
  const hasChildren = new Set(accounts.map((account) => account.parentAccountCode).filter(Boolean));
  const depthOf = (account: (typeof accounts)[number]) => {
    let depth = 0;
    for (let parent = byCode.get(account.parentAccountCode); parent && depth < accounts.length; parent = byCode.get(parent.parentAccountCode)) depth += 1;
    return depth;
  };

  return accounts.map((account) => {
    const posting = postingKnown ? isPosting(account) : !hasChildren.has(account.accountCode) && account.parentAccountCode !== '';
    const depth = depthOf(account);
    // Levels come from the tree; a non-posting account deeper than Sub 3 keeps no level and is flagged by validation.
    const accountLevel = posting ? ChartAccountLevel.SPECIFIC : depth === 0 ? ChartAccountLevel.MAJOR : (SubLevels[depth - 1] ?? '');
    return withDefaults({
      ...account,
      accountLevel,
      isPostingAccount: posting ? 'Yes' : 'No',
      accountType: normalizeType(account.accountType) || inheritedType(account, byCode),
    });
  });
}

/**
 * Charts with one title column per level (AccountType, AccountSubType, Category, SubCategory, MainAccount, Description) fill exactly
 * one of them per row. When the mapped title column is empty on some rows, the columns that never share a row with it or each other
 * are those title columns, if together they fill every row once. Returns null for a chart with one title column.
 */
function findTitleColumns(rows: WorkbookRow[], mapping: ChartWorkbookMapping): string[] | null {
  const titleHeader = mapping.columns.accountTitle;
  const filled = (row: WorkbookRow, header: string) => Boolean((row.cells[header] ?? '').trim());
  const codeOf = (row: WorkbookRow) => (mapping.columns.accountCode ? (row.cells[mapping.columns.accountCode] ?? '').trim() : '');
  const accounts = rows.filter((row) => codeOf(row));
  if (!titleHeader || accounts.length === 0 || accounts.every((row) => filled(row, titleHeader))) return null;

  const other = new Set(
    Object.entries(mapping.columns)
      .filter(([field]) => field !== 'accountTitle' && field !== 'accountLevel')
      .map(([, header]) => header),
  );
  const headers = [...new Set(accounts.flatMap((row) => Object.keys(row.cells)))].filter((header) => header !== titleHeader && !other.has(header));
  const count = (header: string) => accounts.filter((row) => filled(row, header)).length;
  const columns = [titleHeader];
  for (const header of headers.sort((a, b) => count(b) - count(a))) {
    if (count(header) > 0 && !accounts.some((row) => filled(row, header) && columns.some((column) => filled(row, column)))) columns.push(header);
  }
  return columns.length > 1 && accounts.every((row) => columns.filter((column) => filled(row, column)).length === 1) ? columns : null;
}

function withDefaults<T extends { accountType: string; accountNature: string; status: string }>(account: T): T {
  const type = normalizeType(account.accountType);
  return {
    ...account,
    accountType: type || account.accountType,
    accountNature: account.accountNature || (type ? (DebitTypes.includes(type) ? AccountNature.DEBIT : AccountNature.CREDIT) : ''),
    status: account.status.toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
  };
}

/** "Assets", "LIABILITIES" or "Expenses" become our type; anything else stays blank. */
function normalizeType(value: string) {
  const text = value.trim().toUpperCase().replace(/IES$/, 'Y').replace(/S$/, '');
  if (text === 'INCOME') return ChartAccountType.REVENUE;
  return (Object.values(ChartAccountType) as string[]).find((type) => type === text) ?? '';
}

function inheritedType(account: { parentAccountCode: string }, byCode: Map<string, { parentAccountCode: string; accountType: string }>) {
  // The step limit stops on a parent loop.
  let parent = byCode.get(account.parentAccountCode);
  for (let steps = 0; parent && steps < byCode.size; steps += 1, parent = byCode.get(parent.parentAccountCode)) {
    const type = normalizeType(parent.accountType);
    if (type) return type;
  }
  return '';
}

export const ChartGroupCodeModes = ['NEXT_FREE', 'SUFFIX'] as const;

/** How added Sub Account 1 groups are named and coded. `{title}` in the title template is the major account's title. */
export type ChartGroupOptions = { titleTemplate: string; codeMode: (typeof ChartGroupCodeModes)[number]; codeSuffix: string };

export const DefaultChartGroupOptions: ChartGroupOptions = { titleTemplate: '{title} - General', codeMode: 'NEXT_FREE', codeSuffix: '-G' };

const MaxCodeLength = 20;
const LevelRank: string[] = [ChartAccountLevel.MAJOR, ChartAccountLevel.SUB1, ChartAccountLevel.SUB2, ChartAccountLevel.SUB3, ChartAccountLevel.SPECIFIC];
const levelKey = (value?: string) =>
  value
    ?.trim()
    .toUpperCase()
    .replace(/[\s_-]+/g, '') ?? '';

/**
 * Our chart needs a Sub Account 1 between a Major account and its Specific accounts. Some charts post straight under the top group,
 * so each such Major gets one added Sub Account 1 group, and those Specific accounts move under it.
 * NEXT_FREE codes the group like its siblings: the major's code with its first zero turned into the highest unused digit (5000000 becomes 5900000).
 * SUFFIX codes it as the major's code plus the suffix (5000000-G). A number is added when the code is taken.
 */
export function addMissingSubGroups(rows: ChartAccountImportRow[], options: ChartGroupOptions = DefaultChartGroupOptions) {
  const byCode = new Map(rows.map((row) => [row.accountCode ?? '', row]));
  const used = new Set(byCode.keys());
  const groupByMajor = new Map<string, ChartAccountImportRow>();
  let nextRowNumber = Math.max(0, ...rows.map((row) => row.rowNumber)) + 1;

  const take = (code: string) => {
    if (!code || code.length > MaxCodeLength || used.has(code)) return null;
    used.add(code);
    return code;
  };
  const codeFor = (majorCode: string) => {
    const stem = majorCode.replace(/0+$/, '');
    if (options.codeMode === 'NEXT_FREE' && stem && stem.length < majorCode.length) {
      for (const digit of '987654321') {
        const code = take((stem + digit).padEnd(majorCode.length, '0'));
        if (code) return code;
      }
    }
    const suffix = options.codeSuffix.trim() || DefaultChartGroupOptions.codeSuffix;
    for (let attempt = 1; attempt < 100; attempt += 1) {
      const code = take(`${majorCode}${suffix}${attempt === 1 ? '' : attempt}`);
      if (code) return code;
    }
    // Left blank: the preview flags it and the user types a code.
    return '';
  };

  const result = rows.map((row) => {
    const parent = row.parentAccountCode ? byCode.get(row.parentAccountCode) : undefined;
    if (!parent || levelKey(row.accountLevel) !== ChartAccountLevel.SPECIFIC || levelKey(parent.accountLevel) !== ChartAccountLevel.MAJOR) return row;
    let group = groupByMajor.get(parent.accountCode ?? '');
    if (!group) {
      group = {
        rowNumber: nextRowNumber++,
        accountCode: codeFor(parent.accountCode ?? ''),
        accountTitle: options.titleTemplate
          .replaceAll('{title}', parent.accountTitle ?? '')
          .trim()
          .slice(0, 250),
        parentAccountCode: parent.accountCode,
        accountLevel: ChartAccountLevel.SUB1,
        accountType: parent.accountType,
        accountNature: parent.accountNature,
        statementSection: parent.statementSection,
        isPostingAccount: 'No',
        contraAccount: 'No',
        showTotal: 'No',
        status: parent.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      };
      groupByMajor.set(parent.accountCode ?? '', group);
    }
    return { ...row, parentAccountCode: group.accountCode };
  });

  const added = [...groupByMajor.values()];
  // Each added group sits right after its major, so the preview reads top-down.
  const ordered = result.flatMap((row) => {
    const group = groupByMajor.get(row.accountCode ?? '');
    return group && levelKey(row.accountLevel) === ChartAccountLevel.MAJOR ? [row, group] : [row];
  });
  return { rows: ordered, addedRowNumbers: added.map((group) => group.rowNumber) };
}
