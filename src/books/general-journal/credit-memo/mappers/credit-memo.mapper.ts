import { SystemGeneratedAuditLabel } from '../../../../common/utils/audit-user.util';
import type { CreditMemoWithEntries, CreditMemoWithRelations } from '../types/credit-memo-with-entries.type';

export function mapCreditMemoListItem(memo: CreditMemoWithRelations) {
  return {
    id: memo.id.toString(),
    branchUnitId: memo.branchUnitId,
    transactionNo: memo.transactionNo,
    documentDate: toDateValue(memo.documentDate),
    partyCode: memo.partyCodeSnapshot,
    partyName: memo.partyNameSnapshot,
    rcCode: memo.rcCodeSnapshot ?? null,
    rcName: memo.rcNameSnapshot ?? null,
    projectId: memo.projectId?.toString() ?? null,
    projectCode: memo.project?.projectCode ?? null,
    projectName: memo.project?.projectName ?? null,
    creditDebitTypeId: memo.creditDebitTypeId.toString(),
    creditMemoType: memo.creditMemoType,
    remarks: memo.remarks ?? null,
    currencyCode: memo.currencyCode,
    exchangeRate: Number(memo.exchangeRate),
    totalAmount: Number(memo.totalAmount),
    status: memo.status,
    createdAt: memo.createdAt.toISOString(),
    updatedAt: memo.updatedAt.toISOString(),
  };
}

export function mapCreditMemo(memo: CreditMemoWithEntries, userNames: Map<number, string>) {
  const lines = (memo.journalEntries || []).map((entry) => ({
    id: entry.id.toString(),
    lineNumber: entry.lineNumber,
    accountId: entry.accountId?.toString() ?? null,
    accountCode: entry.accountCodeSnapshot,
    accountTitle: entry.accountTitleSnapshot,
    particulars: entry.particulars ?? null,
    partyCode: entry.partyCodeSnapshot ?? null,
    partyName: entry.partyNameSnapshot ?? null,
    responsibilityCenterId: entry.responsibilityCenterId?.toString() ?? null,
    responsibilityCenter: entry.responsibilityCenterSnapshot ?? null,
    refNo: entry.refNo ?? null,
    vatType: entry.vatType ?? null,
    atcCode: entry.atcCode ?? null,
    debit: Number(entry.debit),
    credit: Number(entry.credit),
  }));

  return {
    id: memo.id.toString(),
    companyId: memo.companyId,
    branchUnitId: memo.branchUnitId,
    transactionNo: memo.transactionNo,
    documentDate: toDateValue(memo.documentDate),
    partyCode: memo.partyCodeSnapshot,
    partyName: memo.partyNameSnapshot,
    rcCode: memo.rcCodeSnapshot ?? null,
    rcName: memo.rcNameSnapshot ?? null,
    projectId: memo.projectId?.toString() ?? null,
    projectCode: memo.project?.projectCode ?? null,
    projectName: memo.project?.projectName ?? null,
    creditDebitTypeId: memo.creditDebitTypeId.toString(),
    creditMemoType: memo.creditMemoType,
    remarks: memo.remarks ?? null,
    currencyCode: memo.currencyCode,
    exchangeRate: Number(memo.exchangeRate),
    totalAmount: Number(memo.totalAmount),
    status: memo.status,
    lines,
    createdBy: mapAuditUser(memo.createdByUserId, userNames),
    updatedBy: mapOptionalAuditUser(memo.updatedByUserId, userNames),
    submittedBy: mapOptionalAuditUser(memo.submittedByUserId, userNames),
    submittedAt: memo.submittedAt?.toISOString() ?? null,
    postedBy: mapOptionalAuditUser(memo.postedByUserId, userNames),
    postedAt: memo.postedAt?.toISOString() ?? null,
    disapprovedBy: mapOptionalAuditUser(memo.disapprovedByUserId, userNames),
    disapprovedAt: memo.disapprovedAt?.toISOString() ?? null,
    cancelledBy: mapOptionalAuditUser(memo.cancelledByUserId, userNames),
    cancelledAt: memo.cancelledAt?.toISOString() ?? null,
    createdAt: memo.createdAt.toISOString(),
    updatedAt: memo.updatedAt.toISOString(),
  };
}

function mapAuditUser(userId: number | null, userNames: Map<number, string>) {
  return userId === null ? SystemGeneratedAuditLabel : (userNames.get(userId) ?? null);
}

function mapOptionalAuditUser(userId: number | null, userNames: Map<number, string>) {
  return userId === null ? null : (userNames.get(userId) ?? null);
}

function toDateValue(date: Date) {
  return date.toISOString().slice(0, 10);
}
