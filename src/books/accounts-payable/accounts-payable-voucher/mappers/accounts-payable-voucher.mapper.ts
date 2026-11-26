import { SystemGeneratedAuditLabel } from '../../../../common/utils/audit-user.util';
import type { AccountsPayableVoucherWithDetails } from '../types/accounts-payable-voucher-with-details.type';

export function mapAccountsPayableVoucher(voucher: AccountsPayableVoucherWithDetails, userNames: Map<number, string>) {
  return {
    id: voucher.apvId.toString(),
    transactionNo: voucher.transactionNo,
    temporaryId: voucher.temporaryId,
    documentDate: toDateValue(voucher.documentDate),
    supplierInvoiceNo: voucher.supplierInvoiceNo ?? null,
    supplierInvoiceDate: voucher.supplierInvoiceDate ? toDateValue(voucher.supplierInvoiceDate) : null,
    partyId: voucher.partyId?.toString() ?? null,
    partyCode: voucher.partyCodeSnapshot,
    partyName: voucher.partyNameSnapshot,
    address: voucher.addressSnapshot ?? null,
    contactPerson: voucher.contactPersonSnapshot ?? null,
    contactNo: voucher.contactNoSnapshot ?? null,
    projectCode: voucher.projectCode ?? null,
    projectName: voucher.projectName ?? null,
    responsibilityCenterId: voucher.responsibilityCenterId?.toString() ?? null,
    responsibilityCenter: voucher.responsibilityCenterSnapshot ?? null,
    currency: voucher.currencyCode,
    exchangeRate: Number(voucher.exchangeRate),
    amount: Number(voucher.amount),
    termId: voucher.termId?.toString() ?? null,
    terms: voucher.term?.name ?? null,
    dueDate: toDateValue(voucher.dueDate),
    paymentSchedules: Array.isArray(voucher.paymentSchedules) ? voucher.paymentSchedules : [],
    referenceNo: voucher.referenceNo ?? null,
    purchaseOrderId: voucher.purchaseOrderId?.toString() ?? null,
    creditAccountId: voucher.creditAccountId.toString(),
    creditAccountCode: voucher.creditAccount.accountCode,
    creditAccountTitle: voucher.creditAccount.accountTitle,
    payableType: voucher.payableType,
    remarks: voucher.remarks ?? null,
    status: voucher.status,
    details: voucher.details.map((detail) => ({
      id: detail.id.toString(),
      companyId: detail.companyId,
      branchUnitId: detail.branchUnitId,
      partyId: detail.partyId?.toString() ?? null,
      lineNumber: detail.lineNumber,
      expenseAccountId: detail.expenseAccountId.toString(),
      expenseAccountCode: detail.expenseAccountCodeSnapshot,
      expenseType: detail.expenseTypeSnapshot,
      currencyCode: detail.currencyCode,
      exchangeRate: Number(detail.exchangeRate),
      amount: Number(detail.amount),
      grossAmount: Number(detail.grossAmount),
      purchaseOrderEntryId: detail.purchaseOrderEntryId?.toString() ?? null,
      netAmount: Number(detail.netAmount),
      vat: detail.vat ?? null,
      vatPercent: Number(detail.vatPercent),
      vatAmount: Number(detail.vatAmount),
      atc: detail.atc ?? null,
      atcTreatment: detail.atcTreatment,
      atcPercent: Number(detail.atcPercent),
      atcAmount: Number(detail.atcAmount),
      totalAmountDue: Number(detail.totalAmountDue),
      partyCode: detail.partyCodeSnapshot ?? null,
      partyName: detail.partyNameSnapshot ?? null,
      particulars: getTaxCleanedParticulars(detail.particulars, detail.vat, detail.atc),
      responsibilityCenterId: detail.responsibilityCenterId?.toString() ?? null,
      responsibilityCenter: detail.responsibilityCenterSnapshot ?? null,
      referenceNo: detail.referenceNo ?? null,
    })),
    journalEntries: voucher.journalEntries.map((entry) => ({
      id: entry.id.toString(),
      referenceType: entry.referenceType,
      referenceId: entry.referenceId.toString(),
      lineNumber: entry.lineNumber,
      accountId: entry.accountId?.toString() ?? '',
      accountCode: entry.accountCodeSnapshot,
      accountTitle: entry.accountTitleSnapshot,
      currencyCode: entry.currencyCode,
      exchangeRate: Number(entry.exchangeRate),
      particulars: getTaxCleanedParticulars(entry.particulars, entry.vatType, entry.atcCode),
      debit: Number(entry.debit),
      credit: Number(entry.credit),
      vatType: entry.vatType ?? null,
      atcCode: entry.atcCode ?? null,
      partyCode: entry.partyCodeSnapshot ?? null,
      partyName: entry.partyNameSnapshot ?? null,
      responsibilityCenterId: entry.responsibilityCenterId?.toString() ?? null,
      responsibilityCenter: entry.responsibilityCenterSnapshot ?? null,
      refNo: entry.refNo ?? null,
    })),
    createdBy: voucher.createdByUserId === null ? SystemGeneratedAuditLabel : (userNames.get(voucher.createdByUserId) ?? null),
    createdAt: voucher.createdAt.toISOString(),
    updatedBy: (voucher.updatedByUserId && userNames.get(voucher.updatedByUserId)) ?? null,
    updatedAt: voucher.updatedAt.toISOString(),
  };
}

function toDateValue(date: Date) {
  return date.toISOString().slice(0, 10);
}

function getTaxCleanedParticulars(particulars: string | null | undefined, vatTypeOrCode: string | null | undefined, ewtOrAtcCode: string | null | undefined) {
  const normalizedParticulars = particulars?.trim() ?? '';

  if (!normalizedParticulars) {
    return null;
  }

  const hasSelectedTax = Boolean(vatTypeOrCode?.trim() || ewtOrAtcCode?.trim());

  if (hasSelectedTax && isGeneratedTaxParticulars(normalizedParticulars)) {
    return null;
  }

  return normalizedParticulars;
}

function isGeneratedTaxParticulars(value: string) {
  return /^(input vat|ewt)(\s+-\s+.*)?$/i.test(value.trim());
}
