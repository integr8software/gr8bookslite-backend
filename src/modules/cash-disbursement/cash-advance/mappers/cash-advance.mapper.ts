import { SystemGeneratedAuditLabel } from '../../../../common/utils/audit-user.util';
import type { CashAdvanceWithPayload } from '../prisma/cash-advance.include';

export function mapCashAdvance(record: CashAdvanceWithPayload, userNames: Map<number, string>) {
  return {
    id: record.id.toString(),
    transactionNo: record.transactionNo,
    transNo: record.transactionNo,
    documentDate: toDateValue(record.documentDate),
    dueDate: record.dueDate ? toDateValue(record.dueDate) : null,
    partyId: record.partyId?.toString() ?? null,
    partyCode: record.partyCodeSnapshot || record.party?.partyCodeNo || '',
    partyName: record.partyNameSnapshot || record.party?.partyName || '',
    expenseTypeId: record.expenseTypeId?.toString() ?? null,
    expenseTypeSnapshot: record.expenseTypeSnapshot ?? null,
    expenseType: record.expenseType?.name ?? record.expenseTypeSnapshot ?? null,
    disbursementType: record.expenseType?.name ?? record.expenseTypeSnapshot ?? null,
    expenseAccountId: record.expenseAccountId?.toString() ?? null,
    creditAccountId: record.expenseAccountId?.toString() ?? null,
    accountCode: record.accountCodeSnapshot || record.expenseAccount?.accountCode || '',
    accountTitle: record.accountTitleSnapshot || record.expenseAccount?.accountTitle || '',
    responsibilityCenterId: record.responsibilityCenterId?.toString() ?? null,
    responsibilityCenter: record.responsibilityCenterSnapshot ?? null,
    responsibilityCenterCode: record.responsibilityCenterCodeSnapshot ?? null,
    costCenter: record.responsibilityCenterSnapshot ?? null,
    costCenterCode: record.responsibilityCenterCodeSnapshot ?? null,
    projectId: record.projectId?.toString() ?? null,
    projectName: record.projectNameSnapshot ?? null,
    projectCode: record.projectCodeSnapshot ?? null,
    projectRef: record.projectNameSnapshot ?? null,
    currencyCode: record.currencyCode,
    exchangeRate: Number(record.exchangeRate),
    amount: Number(record.amount),
    remarks: record.remarks ?? null,
    status: record.status,
    createdBy: record.createdByUserId === null ? SystemGeneratedAuditLabel : (userNames.get(record.createdByUserId) ?? null),
    createdAt: record.createdAt.toISOString(),
    updatedBy: (record.updatedByUserId && userNames.get(record.updatedByUserId)) ?? null,
    updatedAt: record.updatedAt?.toISOString() ?? null,
  };
}

function toDateValue(date: Date) {
  return date.toISOString().slice(0, 10);
}
