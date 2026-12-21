import { ChartAccountLevel, ChartAccountStatus, ChartAccountType, type AccountNature, type ChartAccount } from '#gr8neo/prisma/books';
import { CreditDebitTypesDefaults } from '../../financial-setup/credit-debit-types/seed/credit-debit-types.seed';
import { StandardDefaultChartAccounts } from '../../financial-setup/chart-of-accounts/seed/chart-of-accounts-defaults.seed';
import { getAllowedChildLevels, nextSiblingCode } from '../../financial-setup/chart-of-accounts/utils/chart-account-code.util';
import { StandardDefaultAccountMappings } from '../../financial-setup/chart-of-accounts/seed/chart-of-accounts-system-groups.seed';
import { getSystemTagsForMapping } from '../../financial-setup/chart-of-accounts/seed/chart-of-accounts.seed';
import {
  getAccountRoleIssue,
  normalizeAccountGroupTags,
  SystemAccountGroupTags,
} from '../../financial-setup/chart-of-accounts/utils/system-account-groups.util';

export type SetupAccount = Pick<
  ChartAccount,
  | 'id'
  | 'parentAccountId'
  | 'accountCode'
  | 'accountTitle'
  | 'accountLevel'
  | 'accountType'
  | 'accountNature'
  | 'accountGroup'
  | 'isPostingAccount'
  | 'status'
  | 'deletedAt'
>;

export type SetupMemoNewAccount = {
  parentId: string;
  parentCode: string;
  parentTitle: string;
  accountCode: string;
  accountTitle: string;
  accountType: ChartAccountType;
  accountLevel: ChartAccountLevel;
  accountNature: AccountNature;
  isPostingAccount: true;
};

export type SetupRecommendations = {
  source: 'AI' | 'GROUPS';
  mappings: Array<{ moduleCode: string; accountRole: string; chartAccountId: string }>;
  records: {
    disbursementTypes: Array<{ name: string; expenseCoaId: string }>;
    collectionTypes: Array<{ name: string; revenueCoaId: string }>;
    services: Array<{ name: string; revenueCoaId: string }>;
  };
  /** AI's account for each default Credit and Debit Type (by memo kind and name); a default without a fitting account is left out. */
  memoAccounts?: Array<{ memoKind: string; name: string; accountId?: string; newAccount?: SetupMemoNewAccount }>;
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
You receive "accounts" (id, code, title, type, nature): its posting accounts, "groups" (id, code, title, level, type): its group accounts,
and "memoTypes" (memoKind, name, description, standardAccount): the default Credit and Debit Memo Types, each with the standard account
(title, type, nature) its memo posts to.
Return JSON only: {"memoTypes":[{"memoKind":"CREDIT|DEBIT","name":"<a memoTypes name>","accountId":"<an accounts id>"} or
{"memoKind":"CREDIT|DEBIT","name":"<a memoTypes name>","parentId":"<a groups id>","accountTitle":"<title>"}]}
For every memoTypes entry, answer the posting account that is its standardAccount, by meaning even when the wording differs (for
example "Sales Returns and Allowances" is Sales Returns, "Discounts Given" is Sales Discount, "Delivery Income" is Freight and Delivery
Income). It has the standardAccount type; a revenue standardAccount with debit nature is a contra-revenue account (returns, discounts,
allowances) and is never a normal revenue account, and a revenue standardAccount with credit nature is never a contra account.
Never post a memo to an unrelated account such as the main sales or service revenue for a return, discount, allowance or charge.
Only when no account is it, add an account: pick the most specific group of the standardAccount type that fits it (for example
the revenue group that holds sales for Sales Returns, an other income group for Freight and Delivery Income), with a short title in the
chart's own style based on the standardAccount title. Memo types with the same standardAccount get the same title.
Use only ids from the input. Skip an entry when no group fits.`;

export type AiAnswer = {
  mappings?: Array<{ role?: string; accountId?: string }>;
  disbursementTypes?: Array<{ name?: string; accountId?: string }>;
  collectionTypes?: Array<{ name?: string; accountId?: string }>;
  services?: Array<{ name?: string; accountId?: string }>;
  memoTypes?: Array<{ memoKind?: string; name?: string; accountId?: string; parentId?: string; accountTitle?: string }>;
};

/** The default Credit and Debit Types sent to AI; its answer is kept only for these names. */
export const MemoTypePrompts = CreditDebitTypesDefaults.map(({ memoKind, name, description, defaultAccountCode }) => {
  const standard = StandardDefaultChartAccounts.find((account) => account.accountCode === defaultAccountCode)!;
  return {
    memoKind,
    name,
    description,
    standardAccount: { title: standard.accountTitle, type: standard.accountType, nature: standard.accountNature },
  };
});

const normalizeTitle = (title: string) => title.trim().toLowerCase().replace(/\s+/g, ' ');

/** Keeps AI memo accounts for known default names on active posting accounts, one per memo kind and name. */
export function sanitizeMemoAccounts(answer: Pick<AiAnswer, 'memoTypes'>, accounts: SetupAccount[]): NonNullable<SetupRecommendations['memoAccounts']> {
  const byId = new Map(accounts.map((account) => [account.id.toString(), account]));
  const byTitle = new Map(accounts.map((account) => [normalizeTitle(account.accountTitle), account]));
  const memos = new Map(MemoTypePrompts.map((memo) => [`${memo.memoKind}:${memo.name}`, memo]));
  const taken = new Set(accounts.map((account) => account.accountCode));
  const newByTitle = new Map<string, SetupMemoNewAccount>();
  const seen = new Set<string>();
  const fits = (standard: (typeof MemoTypePrompts)[number]['standardAccount'], account: SetupAccount) =>
    account.isPostingAccount &&
    account.status === ChartAccountStatus.ACTIVE &&
    !account.deletedAt &&
    account.accountType === standard.type &&
    (standard.type !== ChartAccountType.REVENUE || account.accountNature === standard.nature);

  return (answer.memoTypes ?? []).flatMap((item): NonNullable<SetupRecommendations['memoAccounts']> => {
    const key = `${item.memoKind}:${item.name}`;
    const memo = memos.get(key);
    if (!memo || seen.has(key)) return [];
    const standard = memo.standardAccount;
    const found = item.accountId ? byId.get(item.accountId) : undefined;
    const title = typeof item.accountTitle === 'string' ? item.accountTitle.trim().slice(0, 250) : '';
    const titled = !found && title ? byTitle.get(normalizeTitle(title)) : undefined;
    const account = found ?? titled;
    if (account) {
      if (!fits(standard, account)) return [];
      seen.add(key);
      return [{ memoKind: memo.memoKind, name: memo.name, accountId: account.id.toString() }];
    }

    const shared = title ? newByTitle.get(normalizeTitle(title)) : undefined;
    if (shared) {
      if (shared.accountType !== standard.type || shared.accountNature !== standard.nature) return [];
      seen.add(key);
      return [{ memoKind: memo.memoKind, name: memo.name, newAccount: shared }];
    }
    const parent = item.parentId ? byId.get(item.parentId) : undefined;
    if (!title || !parent || parent.isPostingAccount || parent.status !== ChartAccountStatus.ACTIVE || parent.deletedAt) return [];
    if (parent.accountType !== standard.type || !getAllowedChildLevels(parent.accountLevel).includes(ChartAccountLevel.SPECIFIC)) return [];
    const siblings = accounts.filter((child) => child.parentAccountId === parent.id).map((child) => child.accountCode);
    const accountCode = nextSiblingCode(parent.accountCode, siblings, taken);
    taken.add(accountCode);
    const newAccount: SetupMemoNewAccount = {
      parentId: parent.id.toString(),
      parentCode: parent.accountCode,
      parentTitle: parent.accountTitle,
      accountCode,
      accountTitle: title,
      accountType: standard.type,
      accountLevel: ChartAccountLevel.SPECIFIC,
      accountNature: standard.nature,
      isPostingAccount: true,
    };
    newByTitle.set(normalizeTitle(title), newAccount);
    seen.add(key);
    return [{ memoKind: memo.memoKind, name: memo.name, newAccount }];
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
