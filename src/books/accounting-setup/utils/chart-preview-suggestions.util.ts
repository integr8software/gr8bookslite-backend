import { AccountNature, ChartAccountLevel, ChartAccountType } from '#gr8neo/prisma/books';
import { assertCanCreateAccountLevel } from '../../financial-setup/chart-of-accounts/utils/chart-account-code.util';
import type { ChartAccountImportRow } from './chart-account-import.util';
import type { ChartWorkbookMapping, WorkbookRow } from './chart-workbook-transform.util';

export type ChartSuggestionField = 'parentAccountCode' | 'accountTitle' | 'accountType' | 'accountNature' | 'contraAccount';

/** A fix for one preview row. Nothing changes until the user applies it (decision 2026-12-15). */
export type ChartRowSuggestion = { row: number; message: string; changes: Partial<Record<ChartSuggestionField, string>> };

/** An unused sheet column that looks like one of our chart fields; applied only when the user chooses it. */
export type ChartMappingSuggestion = { field: 'accountLevel' | 'statementSection'; header: string; values: Record<string, string>; message: string };

/** What the AI may answer; every part is checked against the preview rows before use. */
export type AiChartReview = {
  parents?: Array<{ row?: unknown; parentAccountCode?: unknown }>;
  titles?: Array<{ row?: unknown; accountTitle?: unknown }>;
  types?: Array<{ row?: unknown; accountType?: unknown; reason?: unknown }>;
};

export const ChartReviewAiPrompt = `You review a company's Chart of Accounts before it is imported into accounting software.
You receive "accounts" (row, code, title, type, nature, parent, posting) and "orphans" (rows with no parent, each with "candidates": the group codes it may sit under).
Return JSON only: {"parents":[{"row":1,"parentAccountCode":"<one of its candidates>"}],"titles":[{"row":1,"accountTitle":"<corrected title>"}],"types":[{"row":1,"accountType":"ASSET|LIABILITY|EQUITY|REVENUE|EXPENSE","reason":"<short reason>"}]}
Rules: for each orphan pick the candidate group whose title fits the account best.
Check every title for misspelled words (for example "Non Current Asses" should be "Non Current Assets"); fix only the misspelled words
and keep the rest of the wording, abbreviations and letter case.
Check every type against its title: a cost or expense typed as REVENUE (for example "Cost of Services"), or income typed as EXPENSE
(for example "Other Income" or "Interest on Bank Deposits"), gets a type with a short reason.
Leave a list empty when nothing applies.`;

const DebitTypes: string[] = [ChartAccountType.ASSET, ChartAccountType.EXPENSE];
const Types: string[] = Object.values(ChartAccountType);
const ContraTitle = /\b(allowance|accumulated|accum)\b/i;
const CostTitle = /^cost of\b/i;
const LevelValue = /^(account type|account sub ?type|main account|(sub ?)?category|sub account|major|specific|sub ?[123])$/i;
const SectionValue = /^(balance sheet|income statement|profit (and|&) loss|statement of financial position|statement of comprehensive income)$/i;

const isYes = (value?: string | boolean) => value === true || /^(yes|y|true|1)$/i.test(String(value ?? '').trim());
const normalNature = (type: string) => (DebitTypes.includes(type) ? AccountNature.DEBIT : AccountNature.CREDIT);
const oppositeNature = (nature: string) => (nature === AccountNature.DEBIT ? AccountNature.CREDIT : AccountNature.DEBIT);

function canHold(parent: ChartAccountImportRow, row: ChartAccountImportRow) {
  try {
    assertCanCreateAccountLevel(parent.accountLevel as ChartAccountLevel, row.accountLevel as ChartAccountLevel);
    return true;
  } catch {
    return false;
  }
}

/** Non-Major rows without a parent, each with the same-type group accounts that may hold it. */
export function findOrphanRows(rows: ChartAccountImportRow[]) {
  const groups = rows.filter((row) => row.accountCode && !isYes(row.isPostingAccount));
  return rows
    .filter((row) => row.accountCode && !row.parentAccountCode?.trim() && row.accountLevel && row.accountLevel !== ChartAccountLevel.MAJOR)
    .map((row) => ({ row, candidates: groups.filter((group) => group !== row && group.accountType === row.accountType && canHold(group, row)) }));
}

const belowMajor = (candidates: ChartAccountImportRow[]) => candidates.find((group) => group.accountLevel !== ChartAccountLevel.MAJOR) ?? candidates[0];

/** Suggested fixes per row: a parent for each orphan (AI's pick, else a fitting group below a Major), contra and nature checks, and AI title and type checks. */
export function suggestChartFixes(rows: ChartAccountImportRow[], ai: AiChartReview = {}): ChartRowSuggestion[] {
  const suggestions: ChartRowSuggestion[] = [];
  const byRow = new Map(rows.map((row) => [row.rowNumber, row]));

  for (const { row, candidates } of findOrphanRows(rows)) {
    const aiCode = ai.parents?.find((item) => item.row === row.rowNumber)?.parentAccountCode;
    const aiPick = candidates.find((group) => group.accountCode === aiCode);
    const pick = aiPick ?? belowMajor(candidates);
    suggestions.push(
      pick
        ? {
            row: row.rowNumber,
            message: `No parent group in the file. Suggested parent${aiPick ? ' (AI)' : ''}: ${pick.accountCode} ${pick.accountTitle}.`,
            changes: { parentAccountCode: pick.accountCode },
          }
        : {
            row: row.rowNumber,
            message: `No parent group in the file and no ${row.accountType} group can hold it. Add a group, then type its code as the parent.`,
            changes: {},
          },
    );
  }

  for (const row of rows) {
    const { accountType: type, accountNature: nature, accountTitle: title } = row;
    if (!type || !nature || !Types.includes(type)) continue;
    if (isYes(row.contraAccount)) {
      const contraNature = oppositeNature(normalNature(type));
      if (nature !== contraNature) {
        suggestions.push({
          row: row.rowNumber,
          message: `A contra ${type} account reduces its group, so it usually has ${contraNature} nature; this row has ${nature}.`,
          changes: { accountNature: contraNature },
        });
      }
      continue;
    }
    // Allowance and accumulated depreciation reduce assets; an expense such as "Rice Allowance" is not a contra account.
    if (type === ChartAccountType.ASSET && ContraTitle.test(title ?? '')) {
      const contraNature = oppositeNature(normalNature(type));
      suggestions.push({
        row: row.rowNumber,
        message: `"${title}" reduces another ${type} account, so it is usually a contra account with ${contraNature} nature.`,
        changes: nature === contraNature ? { contraAccount: 'Yes' } : { accountNature: contraNature, contraAccount: 'Yes' },
      });
    } else if (nature !== normalNature(type)) {
      suggestions.push({
        row: row.rowNumber,
        message: `${type} accounts usually have ${normalNature(type)} nature; this row has ${nature}.`,
        changes: { accountNature: normalNature(type) },
      });
    }
  }

  for (const item of ai.titles ?? []) {
    const row = byRow.get(item.row as number);
    const title = typeof item.accountTitle === 'string' ? item.accountTitle.trim() : '';
    if (!row || !title || title.length > 250 || title === row.accountTitle?.trim()) continue;
    suggestions.push({ row: row.rowNumber, message: `Possible typo (AI). Suggested title: "${title}".`, changes: { accountTitle: title } });
  }

  const byCode = new Map(rows.filter((row) => row.accountCode).map((row) => [row.accountCode!.trim(), row]));
  const groups = rows.filter((row) => row.accountCode && !isYes(row.isPostingAccount));
  // A parent must have the row's type (as Chart of Accounts maintenance requires), below a Major when one fits, as for orphans.
  const parentOfType = (row: ChartAccountImportRow, type: string) => {
    return belowMajor(groups.filter((group) => group !== row && group.accountType === type && canHold(group, row)));
  };
  const retypedByAi = new Set<number>();
  // AI answers vary (QA 2026-12-17: "Cost of Sales" typed REVENUE was missed): a cost typed as revenue is always flagged.
  const aiTyped = new Set((ai.types ?? []).map((item) => item.row));
  const ruleTypes = rows
    .filter((row) => row.accountType === ChartAccountType.REVENUE && CostTitle.test(row.accountTitle ?? '') && !aiTyped.has(row.rowNumber))
    .map((row) => ({ row: row.rowNumber, accountType: ChartAccountType.EXPENSE, reason: 'A cost is an EXPENSE account.', rule: true }));

  for (const item of [...(ai.types ?? []), ...ruleTypes]) {
    const row = byRow.get(item.row as number);
    const type = typeof item.accountType === 'string' ? item.accountType.toUpperCase() : '';
    if (!row || !Types.includes(type) || type === row.accountType || retypedByAi.has(row.rowNumber)) continue;
    const reason = typeof item.reason === 'string' && item.reason.trim() ? ` ${item.reason.trim().slice(0, 200)}` : '';
    const parent = row.parentAccountCode?.trim() ? byCode.get(row.parentAccountCode.trim()) : undefined;
    const newParent = parent && parent.accountType !== type && !retypedByAi.has(parent.rowNumber) ? parentOfType(row, type) : undefined;
    retypedByAi.add(row.rowNumber);
    suggestions.push({
      row: row.rowNumber,
      message:
        `"${row.accountTitle}" reads like ${type}, not ${row.accountType}${'rule' in item ? '' : ' (AI)'}.${reason} Suggested: ${type} with ${normalNature(type)} nature` +
        (newParent ? `, under ${newParent.accountCode} ${newParent.accountTitle} (a parent must have the same type).` : '.'),
      changes: { accountType: type, accountNature: normalNature(type), ...(newParent ? { parentAccountCode: newParent.accountCode } : {}) },
    });
    // A child must have its parent's type, so the accounts under a retyped group take the same type.
    if (isYes(row.isPostingAccount)) continue;
    // seen stops a parent loop (a row that is its own parent) from recursing forever.
    const below = (code: string, seen: Set<string>): ChartAccountImportRow[] =>
      rows
        .filter((child) => child.parentAccountCode?.trim() === code)
        .flatMap((child) => {
          const childCode = child.accountCode?.trim();
          if (!childCode || seen.has(childCode)) return [child];
          return [child, ...below(childCode, new Set(seen).add(childCode))];
        });
    const rootCode = row.accountCode?.trim();
    for (const child of rootCode ? below(rootCode, new Set([rootCode])) : []) {
      if (child === row) continue;
      if (retypedByAi.has(child.rowNumber) || child.accountType === type) continue;
      retypedByAi.add(child.rowNumber);
      suggestions.push({
        row: child.rowNumber,
        message: `Its group ${row.accountCode} ${row.accountTitle} is suggested as ${type}, and an account must have its parent's type. Suggested: ${type} with ${normalNature(type)} nature.`,
        changes: { accountType: type, accountNature: normalNature(type) },
      });
    }
  }

  for (const row of rows) {
    const parent = row.parentAccountCode?.trim() ? byCode.get(row.parentAccountCode.trim()) : undefined;
    if (!parent || !row.accountType || !parent.accountType || parent.accountType === row.accountType || retypedByAi.has(row.rowNumber)) continue;
    const newParent = parentOfType(row, row.accountType);
    suggestions.push({
      row: row.rowNumber,
      message: newParent
        ? `A parent must have the same type: ${parent.accountCode} is ${parent.accountType}, this row is ${row.accountType}. Suggested parent: ${newParent.accountCode} ${newParent.accountTitle}.`
        : `A parent must have the same type: ${parent.accountCode} is ${parent.accountType}, this row is ${row.accountType}. Change the type, or add a ${row.accountType} group.`,
      changes: newParent ? { parentAccountCode: newParent.accountCode } : {},
    });
  }

  // A suggested type carries its own nature, so a nature-only hint on the same row would contradict it.
  const retyped = new Set(suggestions.filter((item) => item.changes.accountType).map((item) => item.row));
  return suggestions.filter((item) => !(retyped.has(item.row) && Object.keys(item.changes).join() === 'accountNature')).sort((a, b) => a.row - b.row);
}

/** Unused columns whose values look like account levels or statement sections (Balance Sheet, Income Statement). */
export function suggestChartMapping(rows: WorkbookRow[], mapping: ChartWorkbookMapping): ChartMappingSuggestion[] {
  const used = new Set(Object.values(mapping.columns));
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row.cells)))].filter((header) => !used.has(header));
  const distinct = (header: string) => [...new Set(rows.map((row) => (row.cells[header] ?? '').trim()).filter(Boolean))];
  const find = (pattern: RegExp) =>
    headers.find((header) => {
      const values = distinct(header);
      return values.length > 0 && values.length <= 20 && values.every((value) => pattern.test(value));
    });
  const suggestions: ChartMappingSuggestion[] = [];

  const levelHeader = mapping.columns.accountLevel ? undefined : find(LevelValue);
  if (levelHeader) {
    const values = Object.fromEntries(distinct(levelHeader).map((value) => [value, levelFor(value)]));
    const majors = Object.keys(values).filter((value) => values[value] === ChartAccountLevel.MAJOR);
    suggestions.push({
      field: 'accountLevel',
      header: levelHeader,
      values,
      message: `"${levelHeader}" holds each account's level. Use it as Account Level so rows marked ${majors.map((value) => `"${value}"`).join(', ') || 'Major'} stay top-level groups.`,
    });
  }

  const sectionHeader = mapping.columns.statementSection ? undefined : find(SectionValue);
  if (sectionHeader) {
    suggestions.push({
      field: 'statementSection',
      header: sectionHeader,
      values: {},
      message: `"${sectionHeader}" names each account's statement (${distinct(sectionHeader).join(', ')}). Use it as Statement Section.`,
    });
  }
  return suggestions;
}

function levelFor(value: string) {
  if (/^(account type|major)$/i.test(value)) return ChartAccountLevel.MAJOR;
  if (/^(sub account|specific)$/i.test(value)) return ChartAccountLevel.SPECIFIC;
  // Old-system exports put a "Main Account" under a Category (Accounts Payables under Current Liabilities).
  if (/^(sub ?category|main account|sub ?3)$/i.test(value)) return ChartAccountLevel.SUB3;
  if (/^(category|sub ?2)$/i.test(value)) return ChartAccountLevel.SUB2;
  return ChartAccountLevel.SUB1;
}
