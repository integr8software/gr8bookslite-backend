import { ChartAccountLevel, ChartAccountStatus, type ChartAccount } from '#gr8neo/prisma/books';
import { StandardDefaultAccountMappings } from '../../financial-setup/chart-of-accounts/seed/chart-of-accounts-system-groups.seed';
import { getAllowedChildLevels, nextSiblingCode } from '../../financial-setup/chart-of-accounts/utils/chart-account-code.util';
import { canSuggestAccount, CashRoleAiRules, isBankForCashRole, isCashRole, suggestedAccountType } from './suggested-account-fit.util';

export type NewAccountChartAccount = Pick<
  ChartAccount,
  'id' | 'parentAccountId' | 'accountCode' | 'accountTitle' | 'accountLevel' | 'accountType' | 'isPostingAccount' | 'status' | 'deletedAt'
>;

/** A new account to create for an empty Default Accounts role, or an existing account that already has the suggested title. */
export type NewAccountSuggestion =
  | {
      role: string;
      parentId: string;
      parentCode: string;
      parentTitle: string;
      accountCode: string;
      accountTitle: string;
      accountType: string;
      accountLevel: ChartAccountLevel;
      isPostingAccount: boolean;
    }
  | { role: string; existingAccountId: string; accountCode: string; accountTitle: string };

export type NewAccountAiAnswer = { accounts?: Array<{ role?: unknown; existingAccountId?: unknown; parentId?: unknown; accountTitle?: unknown }> };

export const NewAccountAiPrompt = `You add missing accounts to a company's own Chart of Accounts during accounting setup.
You receive "roles" (key, label, description, accountType, postingAccount) that are still empty, "groups" (id, code, title, level, type):
the group accounts, and "postings" (id, code, title, type): the posting accounts.
Return JSON only: {"accounts":[{"role":"<role key>","existingAccountId":"<an id>"} or {"role":"<role key>","parentId":"<a groups id>","accountTitle":"<title>"}]}
Rules: first look for an existing account that already is the role, by meaning even when the wording differs (for example
"VAT Input Tax" is Input VAT, "Accounts Payables" is the Accounts Payable group, "Advances to Suppliers" is Vendor Advances): a group
from "groups" for a group role (postingAccount false), a posting account from "postings" for a posting role. Its type must equal the role accountType (any type when null). Answer its existingAccountId.
A tax role is its exact tax: Creditable Withholding VAT is not Creditable Withholding (income) Tax, and Final Withholding Tax Payable
is not Expanded Withholding Tax Payable; when only the other tax's account exists, add an account instead.
${CashRoleAiRules}
When no such account exists, or it has another type, always add one, never skip it: Revolving Fund under the cash group, Cash Over under the other income group or else
any revenue group, Cash Short under the other or administrative expense group or else any expense group except cost of sales or income tax.
A posting account fills one role only: never give the same existingAccountId to two roles; when no free account is the role, add an account.
Only when none exists, add an account: pick the most specific group whose title fits it best and whose type equals the role accountType (any type when null), for example
Current Assets (not the top Assets group) for an inventory group,
Tax Credit or Prepaid Taxes for Creditable Withholding VAT, Taxes Payable for Final Withholding Tax Payable, Revenues for a sales discount
group. The title is a short account title in the chart's own style, for example "Creditable Withholding VAT" or "Sales Discounts".
Use only group ids from the input. Skip a role when no group fits.`;

/** The roles not yet set, as sent to AI. */
export function newAccountRolePrompts(roleKeys: readonly string[]) {
  return StandardDefaultAccountMappings.filter((role) => roleKeys.includes(`${role.moduleCode}:${role.accountRole}`)).map((role) => ({
    key: `${role.moduleCode}:${role.accountRole}`,
    label: role.label,
    description: role.description,
    accountType: suggestedAccountType(role),
    postingAccount: role.usageType === 'POSTING',
  }));
}

const normalize = (title: string) => title.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Checks AI's answer against the chart (decision 2026-12-16): the parent is an active group of the role's type that can hold the new
 * level; the title is new in the whole chart, else the existing account is offered when it fits the role; each code is unique.
 */
export function buildNewAccountSuggestions(
  roleKeys: readonly string[],
  accounts: readonly NewAccountChartAccount[],
  answer: NewAccountAiAnswer,
  usedAccountIds: readonly string[] = [],
  codeFits: (code: string, accountLevel: ChartAccountLevel) => boolean = () => true,
): NewAccountSuggestion[] {
  const roles = new Map(StandardDefaultAccountMappings.map((role) => [`${role.moduleCode}:${role.accountRole}`, role]));
  const byId = new Map(accounts.map((account) => [account.id.toString(), account]));
  const byTitle = new Map(accounts.map((account) => [normalize(account.accountTitle), account]));
  const taken = new Set(accounts.map((account) => account.accountCode));
  const usedTitles = new Set<string>();
  const done = new Set<string>();
  const usedPosting = new Set(usedAccountIds);
  const isFree = (posting: boolean, account: NewAccountChartAccount) => !posting || !usedPosting.has(account.id.toString());
  const offer = (key: string, posting: boolean, account: NewAccountChartAccount) => {
    if (posting) usedPosting.add(account.id.toString());
    suggestions.push({ role: key, existingAccountId: account.id.toString(), accountCode: account.accountCode, accountTitle: account.accountTitle });
    done.add(key);
  };
  const suggestions: NewAccountSuggestion[] = [];

  for (const item of answer.accounts ?? []) {
    const key = typeof item.role === 'string' ? item.role : '';
    const role = roles.get(key);
    if (!role || !roleKeys.includes(key) || done.has(key)) continue;
    const posting = role.usageType === 'POSTING';
    // AI found an account that already is the role: it is offered when it fits (active, type, posting or group).
    const picked = typeof item.existingAccountId === 'string' ? byId.get(item.existingAccountId) : undefined;
    if (picked && canSuggestAccount(role, picked) && isFree(posting, picked)) {
      offer(key, posting, picked);
      continue;
    }
    // A wrong pick for a cash role (a bank account, a used account) becomes a new account named after the role, in the same group.
    if (picked && !isCashRole(role)) continue;
    let title = picked ? role.label : typeof item.accountTitle === 'string' ? item.accountTitle.trim().slice(0, 250) : '';
    if (!title || usedTitles.has(normalize(title))) continue;

    const existing = byTitle.get(normalize(title));
    if (existing) {
      // A title is never used twice; an account that already has it is offered when it fits the role.
      if (canSuggestAccount(role, existing)) {
        if (isFree(posting, existing)) offer(key, posting, existing);
        continue;
      }
      // A group role whose title is held by a posting account ("Sales Discounts") gets the group next to it: "Sales Discounts Group".
      const groupTitle = `${title} Group`.slice(0, 250);
      if (posting || byTitle.has(normalize(groupTitle)) || usedTitles.has(normalize(groupTitle))) continue;
      title = groupTitle;
    }

    const parentId = picked ? picked.parentAccountId?.toString() : item.parentId;
    let parent = typeof parentId === 'string' ? byId.get(parentId) : undefined;
    // A cash fund does not belong in the Cash in Bank group either: use the first group above it.
    while (parent && isBankForCashRole(role, parent)) parent = byId.get(parent.parentAccountId?.toString() ?? '');
    // Cash Over and Cash Short: a chart may keep "Other Income" under expenses, so a group of the wrong type is swapped for one that fits.
    // Cost of sales and income tax groups are never used: a count difference there would distort gross profit or tax.
    const type = suggestedAccountType(role);
    const isCostOrTax = (group: NewAccountChartAccount) => /cost of|tax/i.test(group.accountTitle);
    if (!role.accountType && isCashRole(role) && (!parent || parent.accountType !== type || isCostOrTax(parent))) {
      const groups = accounts.filter(
        (account) =>
          account.accountType === type &&
          !account.isPostingAccount &&
          account.status === ChartAccountStatus.ACTIVE &&
          !account.deletedAt &&
          !isCostOrTax(account),
      );
      parent = groups.find((group) => /other|misc|general/i.test(group.accountTitle)) ?? groups[0];
    }
    if (!parent?.accountType || parent.isPostingAccount || parent.status !== ChartAccountStatus.ACTIVE || parent.deletedAt) continue;
    const allowed = getAllowedChildLevels(parent.accountLevel);
    const accountLevel = posting ? ChartAccountLevel.SPECIFIC : allowed.find((level) => level !== ChartAccountLevel.SPECIFIC);
    if (!accountLevel || !allowed.includes(accountLevel)) continue;
    const candidate = {
      status: ChartAccountStatus.ACTIVE,
      deletedAt: null,
      accountType: parent.accountType,
      isPostingAccount: posting,
      accountLevel,
      accountTitle: title,
    };
    if (!canSuggestAccount(role, candidate)) continue;

    const siblings = accounts.filter((account) => account.parentAccountId === parent.id).map((account) => account.accountCode);
    const accountCode = nextSiblingCode(parent.accountCode, siblings, taken, (code) => codeFits(code, accountLevel));
    if (!accountCode) continue;
    taken.add(accountCode);
    usedTitles.add(normalize(title));
    done.add(key);
    suggestions.push({
      role: key,
      parentId: parent.id.toString(),
      parentCode: parent.accountCode,
      parentTitle: parent.accountTitle,
      accountCode,
      accountTitle: title,
      accountType: parent.accountType,
      accountLevel,
      isPostingAccount: posting,
    });
  }

  return suggestions;
}
