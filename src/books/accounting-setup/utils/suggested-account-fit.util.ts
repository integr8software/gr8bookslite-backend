import { ChartAccountType, type ChartAccount } from '#gr8neo/prisma/books';
import type { StandardDefaultAccountMappings } from '../../financial-setup/chart-of-accounts/seed/chart-of-accounts-system-groups.seed';
import { getAccountRoleIssue } from '../../financial-setup/chart-of-accounts/utils/system-account-groups.util';

type AccountRole = (typeof StandardDefaultAccountMappings)[number];
type SuggestedAccount = Pick<ChartAccount, 'status' | 'deletedAt' | 'accountType' | 'isPostingAccount' | 'accountLevel' | 'accountTitle'>;

/** Cash the company holds itself, and its count differences: a bank account or bank charge is never suggested for them. */
const CashRoles = ['CV:CASH_ON_HAND', 'CD:PETTY_CASH_FUND', 'CD:REVOLVING_FUND', 'CD:CASH_OVER', 'CD:CASH_SHORT'];

/** These roles take any type when the user picks; a suggestion is narrowed to the usual one. */
const SuggestedTypes: Record<string, ChartAccountType> = {
  'CD:CASH_OVER': ChartAccountType.REVENUE,
  'CD:CASH_SHORT': ChartAccountType.EXPENSE,
};

const roleKey = (role: AccountRole) => `${role.moduleCode}:${role.accountRole}`;

export const isCashRole = (role: AccountRole) => CashRoles.includes(roleKey(role));

export const suggestedAccountType = (role: AccountRole): ChartAccountType | null => role.accountType ?? SuggestedTypes[roleKey(role)] ?? null;

// shortcut: a bank account without "bank" in its title is stopped only by the AI prompt, link to Bank Accounts when setup saves them first.
export const isBankForCashRole = (role: AccountRole, account: Pick<ChartAccount, 'accountTitle'>) => isCashRole(role) && /bank/i.test(account.accountTitle);

/** Whether an account may be suggested for a role. Stricter than getAccountRoleIssue, which still decides what the user may pick and save. */
export function canSuggestAccount(role: AccountRole, account: SuggestedAccount) {
  const type = suggestedAccountType(role);
  // Some charts keep "Other Income" under an expense group, so its type alone does not make it a loss account.
  const isIncomeForCashShort = roleKey(role) === 'CD:CASH_SHORT' && /income|revenue/i.test(account.accountTitle);
  return !getAccountRoleIssue(role, account) && (!type || account.accountType === type) && !isBankForCashRole(role, account) && !isIncomeForCashShort;
}

/** Shared by both AI prompts that match accounts to roles. */
export const CashRoleAiRules = `Cash on Hand, Petty Cash Fund and Revolving Fund are physical cash the company holds: never answer a bank account (Cash in Bank, or an account
named after a bank such as PNB or BDO) for them. Each is its own account: the Petty Cash Fund account is not the Revolving Fund.
Cash Over is the gain when a cash count is over: only a cash overage account or a general "Other Income" or "Miscellaneous Income" account.
Cash Short is the loss when a cash count is short: only a cash shortage account or a general "Other Expenses" or "Miscellaneous Expense" account.
An account whose type is not the role accountType never fits, whatever its title: an "Other Income" account of type EXPENSE is neither.
Never answer a specific income or expense for them, such as Interest Income, Sales or Bank Charges. A combined "Cash Over and Short"
account fills only the one of the two whose type it has.`;
