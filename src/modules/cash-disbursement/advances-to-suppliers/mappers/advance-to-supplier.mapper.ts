import { SystemGeneratedAuditLabel } from '../../../../common/utils/audit-user.util';
import type { AdvanceToSupplierWithPayload } from '../prisma/advance-to-supplier.include';

export function mapAdvanceToSupplier(record: AdvanceToSupplierWithPayload, userNames: Map<number, string>) {
  return {
    id: record.id.toString(),
    transactionNo: record.transactionNo,
    temporaryTransactionNo: record.temporaryTransactionNo,
    transNo: record.transactionNo,
    documentDate: toDateValue(record.documentDate),
    partyId: record.partyId?.toString() ?? null,
    partyCode: record.partyCodeSnapshot || record.party?.partyCodeNo || '',
    partyName: record.partyNameSnapshot || record.party?.partyName || '',
    disbursementTypeId: record.disbursementTypeId?.toString() ?? null,
    disbursementTypeSnapshot: record.disbursementTypeSnapshot ?? record.disbursementType?.name ?? null,
    expenseType: record.disbursementTypeSnapshot ?? record.disbursementType?.name ?? null,
    disbursementType: record.disbursementTypeSnapshot ?? record.disbursementType?.name ?? null,
    expenseAccountId: record.expenseAccountId?.toString() ?? null,
    creditAccountId: record.expenseAccountId?.toString() ?? null,
    accountCode: record.accountCodeSnapshot || record.expenseAccount?.accountCode || '',
    accountTitle: record.accountTitleSnapshot || record.expenseAccount?.accountTitle || '',
    responsibilityCenterId: record.responsibilityCenterId?.toString() ?? null,
    responsibilityCenter: record.responsibilityCenterSnapshot ?? null,
    responsibilityCenterCode: record.responsibilityCenterCodeSnapshot ?? null,
    projectId: record.projectId?.toString() ?? null,
    projectName: record.projectNameSnapshot ?? null,
    projectCode: record.projectCodeSnapshot ?? null,
    currency: record.currencyCode,
    exchangeRate: Number(record.exchangeRate),
    poReference: record.poReference,
    totalPoAmount: Number(record.totalPoAmount),
    advancePaymentType: record.advancePaymentType,
    advancePaymentPercentage: Number(record.advancePaymentPercentage),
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
