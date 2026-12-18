import { ChartAccountStatus, ChartAccountType, type ChartAccount } from '#gr8neo/prisma/books';
import { CreditDebitTypesDefaults } from '../../financial-setup/credit-debit-types/seed/credit-debit-types.seed';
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
  /** AI's account for each default Credit and Debit Type (by memo kind and name); a default without a fitting account is left out. */
  memoAccounts?: Array<{ memoKind: string; name: string; accountId: string }>;
};

const RecordLimit = 30;

/**
 * A record type is named for what it is, not by copying its account title (decision 2026-12-16): a name equal to the account title
 * keeps only the part after its last " - " ("Service Revenues - Subscription" becomes "Subscription"); "Electricity" stays.
 */
export function recordNameFromTitle(name: string, accountTitle: string) {
  if (name.trim().toLowerCase() !== accountTitle.trim().toLowerCase()) return name.trim();
  const separator = name.lastIndexOf(' - ');
  const tail = separator >= 0 ? name.slice(separator + 3).trim() : '';
  return tail || name.trim();
}

/** Record kinds the setup suggests from the chart or sorts from an uploaded list. */
export const SetupRecordKinds = ['disbursementTypes', 'collectionTypes', 'services'] as const;
export type SetupRecordKind = (typeof SetupRecordKinds)[number];

/**
 * Accounts a record kind may use (decision 2026-12-15): disbursement and collection types take any active posting account,
 * Accounts Payable and Receivable included, as their modules allow; services sold post to Revenue.
 */
export const fitsRecordKind = (kind: SetupRecordKind, account: SetupAccount) =>
  account.isPostingAccount && (kind !== 'services' || account.accountType === ChartAccountType.REVENUE);

const hasGroupTag = (account: SetupAccount, tags: readonly string[]) => normalizeAccountGroupTags(account.accountGroup).some((tag) => tags.includes(tag));

/** A saved Default Accounts mapping, as `moduleCode:accountRole` to the chart account id. */
export type SetupMapping = { moduleCode: string; accountRole: string; chartAccountId: bigint };

/** Revenue tags of sales accounts (services, item sales, discounts); a collection type is a non-sales collection, so these are left out. */
const SalesRevenueTags = [
  SystemAccountGroupTags.serviceRevenues,
  SystemAccountGroupTags.servicesRevenueParent,
  SystemAccountGroupTags.itemCategorySalesParent,
  SystemAccountGroupTags.salesDiscount,
  SystemAccountGroupTags.discountManagementSalesParent,
];

/**
 * Suggestions from configuration only: account group tags and saved Default Accounts mappings. Titles are never matched.
 * A role gets the first fitting account tagged for it. Collection types (decision 2026-12-15): the mapped Default Receivable
 * (customer collections, Accounts Receivable), then posting Revenue accounts tagged Revenue that are not sales accounts.
 */
export function recommendByGroupTags(accounts: SetupAccount[], savedMappings: readonly SetupMapping[] = []): SetupRecommendations {
  const mappings = StandardDefaultAccountMappings.flatMap((role) => {
    const tags = getSystemTagsForMapping(role.moduleCode, role.accountRole);
    const account = tags.length > 0 ? accounts.find((candidate) => !getAccountRoleIssue(role, candidate) && hasGroupTag(candidate, tags)) : undefined;
    return account ? [{ moduleCode: role.moduleCode, accountRole: role.accountRole, chartAccountId: account.id.toString() }] : [];
  });
  const posting = (type: ChartAccountType) => accounts.filter((account) => account.isPostingAccount && account.accountType === type).slice(0, RecordLimit);
  const receivableId = savedMappings.find((mapping) => mapping.moduleCode === 'PM' && mapping.accountRole === 'DEFAULT_RECEIVABLE_ACCOUNT')?.chartAccountId;
  const receivable = receivableId === undefined ? undefined : accounts.find((account) => account.id === receivableId && account.isPostingAccount);
  const otherIncome = posting(ChartAccountType.REVENUE).filter(
    (account) => hasGroupTag(account, [SystemAccountGroupTags.revenue]) && !hasGroupTag(account, SalesRevenueTags),
  );

  return {
    source: 'GROUPS',
    mappings,
    records: {
      disbursementTypes: posting(ChartAccountType.EXPENSE).map((account) => ({
        name: recordNameFromTitle(account.accountTitle, account.accountTitle),
        expenseCoaId: account.id.toString(),
      })),
      collectionTypes: [...(receivable ? [receivable] : []), ...otherIncome]
        .slice(0, RecordLimit)
        .map((account) => ({ name: recordNameFromTitle(account.accountTitle, account.accountTitle), revenueCoaId: account.id.toString() })),
      services: posting(ChartAccountType.REVENUE)
        .filter((account) => hasGroupTag(account, [SystemAccountGroupTags.serviceRevenues]))
        .map((account) => ({ name: recordNameFromTitle(account.accountTitle, account.accountTitle), revenueCoaId: account.id.toString() })),
    },
  };
}

export const AccountingSetupAiPrompt = `You help a company set up its accounting software from its own Chart of Accounts.
You receive "accounts" (id, code, title, level, type, nature, posting) and "roles" (key, label, description, accountType, postingAccount).
Return JSON only, in this shape:
{"mappings":[{"role":"<role key>","accountId":"<account id>"}],
 "disbursementTypes":[{"name":"<record name>","accountId":"<posting account id, any type>"}],
 "collectionTypes":[{"name":"<record name>","accountId":"<posting account id, any type>"}],
 "services":[{"name":"<service name>","accountId":"<posting REVENUE account id>"}]}
Rules: map a role only to an account whose type matches the role accountType (any type when null) and whose posting flag equals postingAccount.
For a posting role, match by meaning even when the wording differs (for example "Creditable Withholding Tax" fits Creditable Withholding
Income Tax, "VAT Input Tax" fits Input VAT); skip it when no account clearly fits. For a group role (postingAccount false), pick the most
specific group whose title names the role, for example the "Accounts Receivable" group (not Current Assets) for the Accounts Receivable
group and the "Accounts Payable" group (not Current Liabilities) for the Accounts Payable group. Without such a group, pick the closest
group of its type, for example the revenue group for a sales group, the cost of sales or expense group for a cost of sales or expense group,
and the current liabilities group for other current liabilities; skip it only when no group of that type exists. The user confirms every
suggestion before it is saved. Use only ids from the input. Disbursement types are payments: expenses (for example Utilities, Rent),
supplier payments to Accounts Payable and employee advances. List "Supplier Payment" (on Accounts Payable) and "Employee Advance" (on
employee advances) first when those accounts exist, then one for each expense account the company pays to an outside party (rent, utilities, supplies, fees, repairs, fuel,
transportation, communication, insurance, taxes and licenses, and the like). Leave out payroll (salaries, wages, overtime, leave,
13th month, bonuses, allowances, contributions, benefits), depreciation, amortization, doubtful accounts, provisions and accruals.
Collection types are non-sales collections: "Customer Payment" (on Accounts Receivable) and income the chart has an account for (for
example interest or rental income only when such an account exists). A name never claims more than its account: a general "Other
Income" account is "Other Income", not a specific kind of income. Services are services the company sells. At most ${RecordLimit} of each record kind.
Name each record for what it is, short, and not a copy of its account title (for example "Subscription" for the account
"Service Revenues - Subscription", "Utilities - Electricity" for "Electricity").`;

/** Separate from AccountingSetupAiPrompt (QA 2026-12-16): one smaller answer each, so a failed memo answer never drops the mappings. */
export const MemoAccountsAiPrompt = `You help a company set up its accounting software from its own Chart of Accounts.
You receive "accounts" (id, code, title, type) with its posting accounts and "memoTypes" (memoKind, name, description): the default
Credit and Debit Memo Types.
Return JSON only: {"memoTypes":[{"memoKind":"CREDIT|DEBIT","name":"<a memoTypes name>","accountId":"<an accounts id>"}]}
Answer every memoTypes entry with the posting account its memo posts to. A customer credit or debit adjustment (returns, discounts,
price, billing, service, freight, handling, late payment, finance and miscellaneous charges) posts to the company's sales returns or
discounts account when there is one, else to its main sales or service revenue account (or other income for charges). A bank charge posts
to the bank charges expense, a tax adjustment to the output VAT or VAT payable account, and an EWT adjustment to Creditable Withholding Tax.
Skip an entry only when no posting account of a fitting type exists.`;

export type AiAnswer = {
  mappings?: Array<{ role?: string; accountId?: string }>;
  disbursementTypes?: Array<{ name?: string; accountId?: string }>;
  collectionTypes?: Array<{ name?: string; accountId?: string }>;
  services?: Array<{ name?: string; accountId?: string }>;
  memoTypes?: Array<{ memoKind?: string; name?: string; accountId?: string }>;
};

/** The default Credit and Debit Types sent to AI; its answer is kept only for these names. */
export const MemoTypePrompts = CreditDebitTypesDefaults.map(({ memoKind, name, description }) => ({ memoKind, name, description }));

/** Keeps AI memo accounts for known default names on active posting accounts, one per memo kind and name. */
export function sanitizeMemoAccounts(answer: Pick<AiAnswer, 'memoTypes'>, accounts: SetupAccount[]): NonNullable<SetupRecommendations['memoAccounts']> {
  const byId = new Map(accounts.map((account) => [account.id.toString(), account]));
  const known = new Set(MemoTypePrompts.map((memo) => `${memo.memoKind}:${memo.name}`));
  const seen = new Set<string>();
  return (answer.memoTypes ?? []).flatMap((item) => {
    const key = `${item.memoKind}:${item.name}`;
    const account = item.accountId ? byId.get(item.accountId) : undefined;
    if (!known.has(key) || seen.has(key) || !account?.isPostingAccount || account.status !== ChartAccountStatus.ACTIVE || account.deletedAt) return [];
    seen.add(key);
    return [{ memoKind: item.memoKind!, name: item.name!, accountId: account.id.toString() }];
  });
}

/** Keeps only AI suggestions that name real roles and accounts that fit; fills skipped roles from group tags. */
export function sanitizeAiRecommendations(answer: AiAnswer, accounts: SetupAccount[], savedMappings: readonly SetupMapping[] = []): SetupRecommendations {
  const byId = new Map(accounts.map((account) => [account.id.toString(), account]));
  const fallback = recommendByGroupTags(accounts, savedMappings);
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

/**
 * Keeps only named records whose account fits their kind (fitsRecordKind). With keepUnmatched (uploaded lists), a row whose account
 * is missing or does not fit stays with an empty account, so the user reviews it instead of losing it.
 */
export function sanitizeAiRecords(
  answer: Omit<AiAnswer, 'mappings'>,
  accounts: SetupAccount[],
  limit = RecordLimit,
  keepUnmatched = false,
): SetupRecommendations['records'] {
  const byId = new Map(accounts.map((account) => [account.id.toString(), account]));
  const records = (items: AiAnswer['services'], kind: SetupRecordKind) =>
    (items ?? [])
      .flatMap((item) => {
        const account = item.accountId ? byId.get(item.accountId) : undefined;
        const name = item.name?.trim().slice(0, 250);
        if (!name) return [];
        if (account && fitsRecordKind(kind, account))
          return [{ name: recordNameFromTitle(name, account.accountTitle).slice(0, 250), accountId: account.id.toString() }];
        return keepUnmatched ? [{ name, accountId: '' }] : [];
      })
      .slice(0, limit);

  return {
    disbursementTypes: records(answer.disbursementTypes, 'disbursementTypes').map(({ name, accountId }) => ({ name, expenseCoaId: accountId })),
    collectionTypes: records(answer.collectionTypes, 'collectionTypes').map(({ name, accountId }) => ({ name, revenueCoaId: accountId })),
    services: records(answer.services, 'services').map(({ name, accountId }) => ({ name, revenueCoaId: accountId })),
  };
}

/** Most rows of a user's own record list read in one request; the wizard sends longer lists in parts and says so before reading. */
export const UploadedRecordLimit = 100;

export const SetupRecordsAiPrompt = `You read a company's own list of records for its accounting software.
You receive "accounts" (id, code, title, type) from its Chart of Accounts, "headers" and "rows" from the list it uploaded, and "kind".
Return JSON only: {"disbursementTypes":[{"name":"<name>","accountId":"<posting account id, any type>"}],
 "collectionTypes":[{"name":"<name>","accountId":"<posting account id, any type>"}],
 "services":[{"name":"<name>","accountId":"<REVENUE account id>"}]}
When "kind" is given, put every record row under that kind only. Otherwise: disbursement types are payments (expenses, supplier payments,
employee advances), collection types are non-sales collections, services are services the company sells.
Use each row at most once and keep its name. When a row gives only an account (code or title), use that account's title as the name.
Pick the account the row names (by code or title) when it fits; otherwise the one account that clearly fits the name.
When no account clearly fits, still return the row with "accountId":"" so the user can choose. Skip only rows that are not records
(for example headings or totals). Use only ids from the input.`;

/**
 * Without AI. A row's account is the cell matching a posting account code or title; a row with a name only gets the one posting
 * account whose title contains that name (or is contained in it), when exactly one fits. Rows without a usable account are kept with
 * an empty account. Without a kind, Expense rows become disbursement types and Revenue rows services; other rows need a kind.
 */
export function recordsFromRows(rows: string[][], accounts: SetupAccount[], kind?: SetupRecordKind): SetupRecommendations['records'] {
  const posting = accounts.filter((account) => account.isPostingAccount);
  const find = (cell: string) => posting.find((account) => account.accountCode === cell || account.accountTitle.toLowerCase() === cell.toLowerCase());
  const byName = (name: string, target: SetupRecordKind) => {
    const text = name.toLowerCase();
    const matches = posting.filter((account) => {
      const title = account.accountTitle.toLowerCase();
      return fitsRecordKind(target, account) && (title.includes(text) || text.includes(title));
    });
    return matches.length === 1 ? matches[0] : undefined;
  };
  const answer: Required<Omit<AiAnswer, 'mappings' | 'memoTypes'>> = { disbursementTypes: [], collectionTypes: [], services: [] };

  for (const row of rows) {
    const cells = row.map((cell) => cell.trim()).filter(Boolean);
    const named = cells.map(find).find(Boolean);
    const name = cells.find((cell) => !find(cell)) ?? named?.accountTitle;
    if (!name) continue;
    const target: SetupRecordKind | null =
      kind ?? (named?.accountType === ChartAccountType.EXPENSE ? 'disbursementTypes' : named?.accountType === ChartAccountType.REVENUE ? 'services' : null);
    if (!target) continue;
    const account = named ?? byName(name, target);
    answer[target].push({ name, accountId: account?.id.toString() ?? '' });
  }

  return sanitizeAiRecords(answer, accounts, UploadedRecordLimit, true);
}
