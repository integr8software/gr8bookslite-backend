import { BadRequestException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import { ApprovalRuleInclude, type ApprovalRulePayload } from '../mappers/approval-workflow.mapper';

export type RuleApprovalPathEntry = {
  sequence: number;
  userId: number;
};

export function findMatchingApprovalRule(rules: ApprovalRulePayload[], amount: Prisma.Decimal) {
  const amountRules = rules.filter((rule) => rule.ruleType === 'amount').sort(compareApprovalRules);
  const matchedAmountRule = amountRules.find((rule) => matchesAmountRule(rule, amount));

  if (matchedAmountRule) {
    return matchedAmountRule;
  }

  return rules.filter((rule) => rule.ruleType === 'default').sort(compareApprovalRules)[0];
}

function compareApprovalRules(first: ApprovalRulePayload, second: ApprovalRulePayload) {
  const firstOrder = getApprovalRuleOrder(first);
  const secondOrder = getApprovalRuleOrder(second);

  if (firstOrder !== secondOrder) {
    return firstOrder - secondOrder;
  }

  return first.routeName.localeCompare(second.routeName);
}

function getApprovalRuleOrder(rule: ApprovalRulePayload) {
  const match = rule.routeName.match(/(?:condition|route)\s*(\d+)/i);
  const sequence = match ? Number(match[1]) : Number.NaN;

  return Number.isFinite(sequence) ? sequence : Number.MAX_SAFE_INTEGER;
}

function matchesAmountRule(rule: ApprovalRulePayload, amount: Prisma.Decimal) {
  const ruleAmount = parseApprovalAmount(rule.amount);

  if (!ruleAmount) {
    return false;
  }

  if (rule.amountRule === 'greaterThan') {
    return amount.greaterThan(ruleAmount);
  }

  if (rule.amountRule === 'greaterThanOrEqual') {
    return amount.greaterThanOrEqualTo(ruleAmount);
  }

  if (rule.amountRule === 'lessThan') {
    return amount.lessThan(ruleAmount);
  }

  if (rule.amountRule === 'lessThanOrEqual') {
    return amount.lessThanOrEqualTo(ruleAmount);
  }

  return false;
}

function parseApprovalAmount(amount: string) {
  const parsed = Number(amount.replaceAll(',', '').trim());

  return Number.isFinite(parsed) && parsed > 0 ? new Prisma.Decimal(parsed) : null;
}

export function getRuleApprovalPath(rule: ApprovalRulePayload): RuleApprovalPathEntry[] {
  return rule.approverSetup.approvers
    .map((approver) => ({
      sequence: approver.sequence,
      userId: approver.userId,
    }))
    .sort((first, second) => first.sequence - second.sequence);
}

export function isSequentialApprovalRule(rule: ApprovalRulePayload) {
  return rule.ruleType === 'amount' || rule.approverSetup.type === 'Level-based';
}

export type SubmissionApproval = { path: RuleApprovalPathEntry[]; isSequential: boolean };

/**
 * Approval path a submission of this amount follows; an empty path means no approval is required.
 * Mirrors the approval inbox lookup (active rules for the module, else the module's active approver
 * setup as the default rule) so a record never waits For Approval without a matching approver path.
 */
export async function resolveSubmissionApproval(
  db: Pick<Prisma.TransactionClient, 'approvalRule' | 'approverSetup'>,
  companyId: number,
  moduleScope: string,
  amount: Prisma.Decimal.Value,
): Promise<SubmissionApproval> {
  const rules = (await db.approvalRule.findMany({
    where: { companyId, moduleScope, status: 'Active' },
    include: ApprovalRuleInclude,
  })) as unknown as ApprovalRulePayload[];
  if (rules.length) {
    const rule = findMatchingApprovalRule(rules, new Prisma.Decimal(amount));
    return rule ? { path: getRuleApprovalPath(rule), isSequential: isSequentialApprovalRule(rule) } : { path: [], isSequential: false };
  }
  // An inactivated workflow turns approval off; only a module that never had a rule falls back to its approver setup.
  if (await db.approvalRule.findFirst({ where: { companyId, moduleScope }, select: { id: true } })) return { path: [], isSequential: false };
  const setup = await db.approverSetup.findFirst({
    where: { companyId, moduleScope, status: 'Active' },
    include: { approvers: true },
    orderBy: { createdAt: 'asc' },
  });
  if (!setup?.approvers.length) return { path: [], isSequential: false };
  return {
    path: setup.approvers.map(({ sequence, userId }) => ({ sequence, userId })).sort((first, second) => first.sequence - second.sequence),
    isSequential: setup.type === 'Level-based',
  };
}

/** For documents that must never be posted without an approver: rejects a submission no active workflow covers. */
export function assertSubmissionApprovalPath(path: RuleApprovalPathEntry[], documentLabel: string) {
  if (path.length) return;
  throw new BadRequestException(
    `No active approval workflow with an approver matches this ${documentLabel}. Set one up in Approval Management, then submit it again.`,
  );
}

/** Approval amount of a journal-backed document: its journal total debit, as the approval inbox reads it. */
export async function getJournalApprovalAmount(
  db: Pick<Prisma.TransactionClient, 'journalEntryHeader'>,
  companyId: number,
  referenceType: string,
  referenceId: bigint,
  fallback: Prisma.Decimal.Value,
): Promise<Prisma.Decimal.Value> {
  const header = await db.journalEntryHeader.findFirst({ where: { companyId, referenceType, referenceId }, select: { totalDebit: true } });
  return header?.totalDebit ?? fallback;
}
