import { ChartAccountType, type ChartAccount } from '#gr8neo/prisma/books';
import { StandardDefaultAccountMappings } from '../../financial-setup/chart-of-accounts/seed/chart-of-accounts-system-groups.seed';
import { getSystemTagsForMapping } from '../../financial-setup/chart-of-accounts/seed/chart-of-accounts.seed';
import {
  getAccountRoleIssue,
  normalizeAccountGroupTags,
  SystemAccountGroupTags,
} from '../../financial-setup/chart-of-accounts/utils/system-account-groups.util';

export type SetupAccount = Pick<
  ChartAccount,
  'id' | 'accountCode' | 'accountTitle' | 'accountLevel' | 'accountType' | 'accountNature' | 'accountGroup' | 'isPostingAccount' | 'status' | 'deletedAt'
>;

export type SetupRecommendations = {
  source: 'AI' | 'GROUPS';
  mappings: Array<{ moduleCode: string; accountRole: string; chartAccountId: string }>;
  records: {
    disbursementTypes: Array<{ name: string; expenseCoaId: string }>;
    collectionTypes: Array<{ name: string; revenueCoaId: string }>;
    services: Array<{ name: string; revenueCoaId: string }>;
  };
};

const RecordLimit = 30;

const hasGroupTag = (account: SetupAccount, tags: readonly string[]) => normalizeAccountGroupTags(account.accountGroup).some((tag) => tags.includes(tag));

/** Suggestions from the chart's own account group tags: a role gets the first fitting account tagged for it. Titles are never matched. */
export function recommendByGroupTags(accounts: SetupAccount[]): SetupRecommendations {
  const mappings = StandardDefaultAccountMappings.flatMap((role) => {
    const tags = getSystemTagsForMapping(role.moduleCode, role.accountRole);
    const account = tags.length > 0 ? accounts.find((candidate) => !getAccountRoleIssue(role, candidate) && hasGroupTag(candidate, tags)) : undefined;
    return account ? [{ moduleCode: role.moduleCode, accountRole: role.accountRole, chartAccountId: account.id.toString() }] : [];
  });
  const posting = (type: ChartAccountType) => accounts.filter((account) => account.isPostingAccount && account.accountType === type).slice(0, RecordLimit);

  return {
    source: 'GROUPS',
    mappings,
    records: {
      disbursementTypes: posting(ChartAccountType.EXPENSE).map((account) => ({ name: account.accountTitle, expenseCoaId: account.id.toString() })),
      collectionTypes: [],
      services: posting(ChartAccountType.REVENUE)
        .filter((account) => hasGroupTag(account, [SystemAccountGroupTags.serviceRevenues]))
        .map((account) => ({ name: account.accountTitle, revenueCoaId: account.id.toString() })),
    },
  };
}

export const AccountingSetupAiPrompt = `You help a company set up its accounting software from its own Chart of Accounts.
You receive "accounts" (id, code, title, level, type, nature, posting) and "roles" (key, label, description, accountType, postingAccount).
Return JSON only, in this shape:
{"mappings":[{"role":"<role key>","accountId":"<account id>"}],
 "disbursementTypes":[{"name":"<record name>","accountId":"<posting EXPENSE account id>"}],
 "collectionTypes":[{"name":"<record name>","accountId":"<posting REVENUE account id>"}],
 "services":[{"name":"<service name>","accountId":"<posting REVENUE account id>"}]}
Rules: map a role only to an account whose type matches the role accountType (any type when null) and whose posting flag equals postingAccount.
Skip a role when no account clearly fits. Use only ids from the input. Disbursement types are common expense payments (for example Utilities, Rent, Office Supplies).
Collection types are non-sales collections. Services are services the company sells. At most ${RecordLimit} of each record kind.`;

export type AiAnswer = {
  mappings?: Array<{ role?: string; accountId?: string }>;
  disbursementTypes?: Array<{ name?: string; accountId?: string }>;
  collectionTypes?: Array<{ name?: string; accountId?: string }>;
  services?: Array<{ name?: string; accountId?: string }>;
};

/** Keeps only AI suggestions that name real roles and accounts that fit; fills skipped roles from group tags. */
export function sanitizeAiRecommendations(answer: AiAnswer, accounts: SetupAccount[]): SetupRecommendations {
  const byId = new Map(accounts.map((account) => [account.id.toString(), account]));
  const fallback = recommendByGroupTags(accounts);
  const mappings = StandardDefaultAccountMappings.flatMap((role) => {
    const key = `${role.moduleCode}:${role.accountRole}`;
    const suggested = answer.mappings?.find((mapping) => mapping.role === key);
    const account = suggested?.accountId ? byId.get(suggested.accountId) : undefined;
    if (account && !getAccountRoleIssue(role, account)) {
      return [{ moduleCode: role.moduleCode, accountRole: role.accountRole, chartAccountId: account.id.toString() }];
    }
    return fallback.mappings.filter((mapping) => mapping.moduleCode === role.moduleCode && mapping.accountRole === role.accountRole);
  });
  return { source: 'AI', mappings, records: sanitizeAiRecords(answer, accounts) };
}

/** Keeps only records that name a posting account of the right type: Expense for disbursement types, Revenue otherwise. */
export function sanitizeAiRecords(answer: Omit<AiAnswer, 'mappings'>, accounts: SetupAccount[], limit = RecordLimit): SetupRecommendations['records'] {
  const byId = new Map(accounts.map((account) => [account.id.toString(), account]));
  const records = (items: AiAnswer['services'], type: ChartAccountType) =>
    (items ?? [])
      .flatMap((item) => {
        const account = item.accountId ? byId.get(item.accountId) : undefined;
        const name = item.name?.trim().slice(0, 250);
        return name && account?.isPostingAccount && account.accountType === type ? [{ name, accountId: account.id.toString() }] : [];
      })
      .slice(0, limit);

  return {
    disbursementTypes: records(answer.disbursementTypes, ChartAccountType.EXPENSE).map(({ name, accountId }) => ({ name, expenseCoaId: accountId })),
    collectionTypes: records(answer.collectionTypes, ChartAccountType.REVENUE).map(({ name, accountId }) => ({ name, revenueCoaId: accountId })),
    services: records(answer.services, ChartAccountType.REVENUE).map(({ name, accountId }) => ({ name, revenueCoaId: accountId })),
  };
}

/** Most rows a user's own record list may have. */
export const UploadedRecordLimit = 100;

export const SetupRecordsAiPrompt = `You sort a company's own list of records for its accounting software.
You receive "accounts" (id, code, title, type) from its Chart of Accounts and "headers" and "rows" from the list it uploaded.
Return JSON only: {"disbursementTypes":[{"name":"<name>","accountId":"<EXPENSE account id>"}],
 "collectionTypes":[{"name":"<name>","accountId":"<REVENUE account id>"}],
 "services":[{"name":"<name>","accountId":"<REVENUE account id>"}]}
Disbursement types are expense payments (for example Utilities, Rent). Collection types are non-sales collections (for example Rental Income, Interest).
Services are services the company sells. Use each row at most once and keep its name. Pick the account the row names (by code or title) when it fits;
otherwise the closest account of the right type. Skip rows that are not such records. Use only ids from the input.`;

/** Without AI: a row's account is the cell matching a posting account code or title; Expense rows become disbursement types, Revenue rows services. */
export function recordsFromRows(rows: string[][], accounts: SetupAccount[]): SetupRecommendations['records'] {
  const posting = accounts.filter((account) => account.isPostingAccount);
  const find = (cell: string) => posting.find((account) => account.accountCode === cell || account.accountTitle.toLowerCase() === cell.toLowerCase());
  const answer: Omit<AiAnswer, 'mappings'> = { disbursementTypes: [], services: [] };

  for (const row of rows) {
    const cells = row.map((cell) => cell.trim()).filter(Boolean);
    const account = cells.map(find).find(Boolean);
    const name = cells.find((cell) => !find(cell)) ?? account?.accountTitle;
    if (!account || !name) continue;
    const item = { name, accountId: account.id.toString() };
    if (account.accountType === ChartAccountType.EXPENSE) answer.disbursementTypes!.push(item);
    else if (account.accountType === ChartAccountType.REVENUE) answer.services!.push(item);
  }

  return sanitizeAiRecords(answer, accounts, UploadedRecordLimit);
}
