import { SystemGeneratedAuditLabel } from '../../../../common/utils/audit-user.util';
import type { CashAdvanceWithPayload } from '../prisma/cash-advance.include';

export function mapCashAdvance(record: CashAdvanceWithPayload, userNames: Map<number, string>) {
  return {
    id: record.id.toString(),
    transactionNo: record.transactionNo,
    transNo: record.transactionNo,
    documentDate: toDateValue(record.documentDate),
    dueDate: record.liquidationDueDate ? toDateValue(record.liquidationDueDate) : null,
    liquidationTermName: record.liquidationTermNameSnapshot ?? '',
    partyId: record.partyId?.toString() ?? null,
    partyCode: record.partyCodeSnapshot || record.party?.partyCodeNo || '',
    partyName: record.partyNameSnapshot || record.party?.partyName || '',
    disbursementTypeId: record.details[0]?.disbursementTypeId?.toString() ?? null,
    disbursementTypeSnapshot: record.details[0]?.disbursementTypeSnapshot ?? null,
    disbursementType: record.details[0]?.disbursementType?.name ?? record.details[0]?.disbursementTypeSnapshot ?? null,
    disbursementAccountId: record.details[0]?.disbursementAccountId?.toString() ?? null,
    creditAccountId: record.details[0]?.disbursementAccountId?.toString() ?? null,
    accountCode: record.details[0]?.accountCodeSnapshot || record.details[0]?.disbursementAccount?.accountCode || '',
    accountTitle: record.details[0]?.accountTitleSnapshot || record.details[0]?.disbursementAccount?.accountTitle || '',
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
    paymentMethod: record.paymentMethod ?? null,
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
