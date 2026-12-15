import {
  derivePaymentVoucherSourceModule,
  getPaymentVoucherLineSourceReferenceNo,
  toPaymentVoucherLineSourceResponse,
} from '../../cash-voucher/utils/payment-voucher-source';
import { SystemGeneratedAuditLabel } from '../../../../common/utils/audit-user.util';
import type { DisbursementVoucherWithDetails } from '../types/disbursement-voucher-with-details.type';
import { DisbursementVoucherCheckStatusLabels, toDisbursementVoucherCheckStatus } from '../utils/disbursement-voucher-check-status.util';
import { normalizeCheckNo } from '../utils/disbursement-voucher-checks.util';

export function mapDisbursementVoucher(voucher: DisbursementVoucherWithDetails, userNames: Map<number, string>) {
  const partyCode = voucher.partyCodeSnapshot || voucher.party?.partyCodeNo || '';
  const partyName = voucher.partyNameSnapshot || voucher.party?.partyName || '';
  const creditAccountCode = voucher.creditAccount?.accountCode || '';
  const creditAccountTitle = voucher.creditAccount?.accountTitle || '';
  const reimbursementId = voucher.cashAdvanceSettlementDocument?.purpose === 'REIMBURSEMENT' ? voucher.cashAdvanceSettlementDocument.cashAdvanceId : null;
  const sourceDetails = (voucher.details || []).filter((detail) => !isGeneratedDisbursementVoucherDetail(detail));
  const grossAmount = sourceDetails.reduce((sum, detail) => sum + getDisbursementVoucherDetailGrossAmount(detail), 0);
  const netPayableAmount = sourceDetails.reduce((sum, detail) => sum + getDisbursementVoucherDetailDisburseAmount(detail), 0);
  // Check status comes from check releases; the stored detail/paymentDetails checkStatus is never updated by releases.
  const getCheckStatusLabel = (checkNo: unknown) => {
    if (typeof checkNo !== 'string' || !checkNo.trim()) return '';
    const release = (voucher.checkReleases || []).find((item) => normalizeCheckNo(item.checkNo) === normalizeCheckNo(checkNo));
    return DisbursementVoucherCheckStatusLabels[toDisbursementVoucherCheckStatus(release?.status)];
  };
  const storedPaymentDetails =
    voucher.paymentDetails && typeof voucher.paymentDetails === 'object' ? (voucher.paymentDetails as Record<string, unknown>) : null;
  const paymentDetails = storedPaymentDetails
    ? { ...storedPaymentDetails, checkStatus: getCheckStatusLabel(storedPaymentDetails.checkNo) }
    : createEmptyPaymentDetails();

  return {
    id: voucher.id.toString(),
    transactionId: voucher.id.toString(),
    branchUnitId: voucher.branchUnitId,
    transactionNo: voucher.transactionNo,
    voucherNo: voucher.transactionNo,
    journalEntryNo: voucher.journalEntries?.[0]?.jeno.toString() ?? null,
    temporaryTransactionNo: voucher.temporaryTransactionNo,
    documentDate: toDateValue(voucher.documentDate),
    paymentDueDate: voucher.paymentDueDate ? toDateValue(voucher.paymentDueDate) : toDateValue(voucher.documentDate),
    referenceNo: voucher.referenceNoSnapshot ?? null,
    sourceModule: derivePaymentVoucherSourceModule(voucher.details || [], reimbursementId, voucher.fundId),
    cashAdvanceReimbursementId: reimbursementId?.toString() ?? null,
    fundId: voucher.fundId?.toString() ?? null,
    fundSourcePurpose: voucher.fundSourcePurpose ?? null,
    voucherReferenceNo: voucher.voucherReferenceNoSnapshot ?? null,
    invoiceReferenceNo: voucher.invoiceReferenceNoSnapshot ?? null,
    paymentMethod: voucher.paymentMethod,
    paymentTypeId: voucher.paymentTypeId?.toString() ?? null,
    paymentDetails,
    attachments: voucher.attachments ?? [],
    partyId: voucher.partyId?.toString() ?? null,
    partyCode,
    partyName,
    creditAccountId: voucher.creditAccountId?.toString() ?? null,
    creditAccountCode,
    creditAccountTitle,
    projectId: voucher.projectId?.toString() ?? null,
    projectCodeSnapshot: voucher.projectCodeSnapshot ?? null,
    projectNameSnapshot: voucher.projectNameSnapshot ?? null,
    costCenter: voucher.projectCodeSnapshot ?? null,
    department: voucher.projectCodeSnapshot ?? null,
    projectCode: voucher.project?.projectCode ?? voucher.projectCodeSnapshot ?? null,
    projectName: voucher.project?.projectName ?? voucher.projectNameSnapshot ?? null,
    preparedBy: voucher.preparedBy ?? null,
    requestedBy: voucher.preparedBy ?? null,
    currency: voucher.currencyCode,
    currencyCode: voucher.currencyCode,
    exchangeRate: Number(voucher.exchangeRate),
    amount: roundDisbursementVoucherAmount(netPayableAmount || Number(voucher.amount)),
    netPayableAmount: roundDisbursementVoucherAmount(netPayableAmount || Number(voucher.amount)),
    grossAmount: roundDisbursementVoucherAmount(grossAmount || Number(voucher.amount)),
    remarks: voucher.remarks ?? null,
    purpose: voucher.remarks ?? null,
    status: voucher.status,
    details: (voucher.details || []).map((detail) => ({
      id: detail.id.toString(),
      lineNumber: detail.lineNumber,
      accountId: detail.accountId?.toString() ?? null,
      accountCode: detail.accountCodeSnapshot || detail.account?.accountCode || '',
      accountTitle: detail.accountTitleSnapshot || detail.account?.accountTitle || '',
      accountName: detail.accountTitleSnapshot || detail.account?.accountTitle || '',
      disbursementTypeId: detail.disbursementTypeId?.toString() ?? null,
      disbursementTypeSnapshot: detail.disbursementTypeSnapshot ?? null,
      disbursementType: detail.disbursementType?.name ?? detail.disbursementTypeSnapshot ?? null,
      particulars: detail.particulars ?? null,
      debit: Number(detail.debit),
      credit: Number(detail.credit),
      grossAmount: Number(detail.grossAmount),
      netOfVatAmount: Number(detail.netOfVatAmount),
      vatTypeId: detail.vatTypeId ?? null,
      atcId: detail.atcId ?? null,
      atcTreatment: detail.atcTreatment,
      vatType: detail.vatTypeTax?.taxCode ?? null,
      vatCode: detail.vatTypeTax?.taxCode ?? null,
      vatPercent: Number(detail.vatPercent),
      vatAmount: Number(detail.vatAmount),
      atcCode: detail.atcTax?.officialAtcCode ?? detail.atcTax?.taxCode ?? null,
      atcRate: Number(detail.atcRate),
      atcAmount: Number(detail.atcAmount),
      netPayableAmount: Number(detail.netPayableAmount),
      partyId: detail.partyId?.toString() ?? null,
      partyCode: detail.partyCodeSnapshot || detail.party?.partyCodeNo || null,
      partyName: detail.partyNameSnapshot || detail.party?.partyName || null,
      responsibilityCenterId: detail.responsibilityCenterId?.toString() ?? null,
      responsibilityCenter: detail.responsibilityCenterSnapshot || detail.responsibilityCenter?.name || null,
      sourceReferenceNo: getPaymentVoucherLineSourceReferenceNo(detail),
      ...toPaymentVoucherLineSourceResponse(detail),
      checkDate: detail.checkDate ? toDateValue(detail.checkDate) : null,
      checkNo: detail.checkNo ?? null,
      checkStatus: getCheckStatusLabel(detail.checkNo) || null,
    })),
    lineEntries: (voucher.details || []).map((detail) => ({
      id: detail.id.toString(),
      accountCode: detail.accountCodeSnapshot || detail.account?.accountCode || '',
      accountName: detail.accountTitleSnapshot || detail.account?.accountTitle || '',
      checkDate: detail.checkDate ? toDateValue(detail.checkDate) : undefined,
      checkNo: detail.checkNo ?? undefined,
      checkStatus: getCheckStatusLabel(detail.checkNo) || undefined,
      partyCode: detail.partyCodeSnapshot || detail.party?.partyCodeNo || undefined,
      partyName: detail.partyNameSnapshot || detail.party?.partyName || undefined,
      responsibilityCenter: detail.responsibilityCenterSnapshot || detail.responsibilityCenter?.name || undefined,
      sourceReferenceNo: getPaymentVoucherLineSourceReferenceNo(detail),
      ...toPaymentVoucherLineSourceResponse(detail),
      vatType: detail.vatTypeTax?.taxCode ?? undefined,
      atcCode: detail.atcTax?.officialAtcCode ?? detail.atcTax?.taxCode ?? undefined,
      particulars: detail.particulars ?? '',
      debit: Number(detail.debit),
      credit: Number(detail.credit),
      taxRate: '',
      taxDetails: {
        code: detail.vatTypeTax?.taxCode ?? '',
        name: detail.vatTypeTax?.taxCode ?? '',
        responsibilityCenter: detail.responsibilityCenterSnapshot || detail.responsibilityCenter?.name || '',
        referenceNo: getPaymentVoucherLineSourceReferenceNo(detail) ?? '',
        vatType: detail.vatTypeTax?.taxCode ?? '',
        grossAmount: Number(detail.grossAmount),
        netOfVatAmount: Number(detail.netOfVatAmount),
        vatCode: detail.vatTypeTax?.taxCode ?? '',
        vatPercent: Number(detail.vatPercent),
        vatAmount: Number(detail.vatAmount),
        atcCode: detail.atcTax?.officialAtcCode ?? detail.atcTax?.taxCode ?? '',
        atcRate: Number(detail.atcRate),
        atcAmount: Number(detail.atcAmount),
        amount: Number(detail.netPayableAmount || detail.debit),
      },
      status: Number(detail.debit) === Number(detail.credit) ? 'Balanced' : 'Pending',
    })),
    journalEntries: (voucher.journalEntries || []).map((entry) => ({
      id: entry.id.toString(),
      referenceType: entry.referenceType,
      referenceId: entry.referenceId.toString(),
      lineNumber: entry.lineNumber,
      accountId: entry.accountId?.toString() ?? '',
      accountCode: entry.accountCodeSnapshot,
      accountTitle: entry.accountTitleSnapshot,
      currencyCode: entry.currencyCode,
      exchangeRate: Number(entry.exchangeRate),
      particulars: entry.particulars,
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
    updatedAt: voucher.updatedAt ? voucher.updatedAt.toISOString() : null,
  };
}

function createEmptyPaymentDetails() {
  return {
    bankAccountCode: '',
    bankAccountName: '',
    bankAccountNo: '',
    bankAccountTitle: '',
    bankBranch: '',
    bankName: '',
    checkDate: '',
    checkNo: '',
    checkStatus: '',
    isMultiCheckNumber: false,
    payee: '',
    paymentReferenceNo: '',
    transferAccountName: '',
    transferAccountNo: '',
    transferToBank: '',
    transferTo: '',
  };
}

function toDateValue(date: Date) {
  return date.toISOString().slice(0, 10);
}

function getDisbursementVoucherDetailGrossAmount(detail: DisbursementVoucherWithDetails['details'][number]) {
  const storedGrossAmount = Number(detail.grossAmount);
  const debitAmount = Number(detail.debit);
  const vatPercent = Number(detail.vatPercent);

  if (storedGrossAmount > 0 && debitAmount > 0 && vatPercent > 0 && Math.abs(storedGrossAmount - debitAmount) <= 0.01) {
    const netRatio = 1 - vatPercent / 100;

    if (netRatio > 0) {
      return debitAmount / netRatio;
    }
  }

  return storedGrossAmount || debitAmount;
}

function getDisbursementVoucherDetailDisburseAmount(detail: DisbursementVoucherWithDetails['details'][number]) {
  const grossAmount = getDisbursementVoucherDetailGrossAmount(detail);
  const atcRate = Number(detail.atcRate);

  if (grossAmount > 0 && atcRate > 0) {
    return grossAmount - grossAmount * (atcRate / 100);
  }

  return Number(detail.netPayableAmount) || grossAmount;
}

function isGeneratedDisbursementVoucherDetail(detail: DisbursementVoucherWithDetails['details'][number]) {
  const accountTitle = (detail.accountTitleSnapshot || detail.account?.accountTitle || '').trim().toLowerCase();
  const debit = Number(detail.debit);
  const credit = Number(detail.credit);

  if (credit > 0 && debit <= 0) {
    return true;
  }

  return (
    accountTitle === 'input vat' ||
    accountTitle === 'expanded withholding tax' ||
    accountTitle === 'cash on hand' ||
    accountTitle === 'cash in bank' ||
    accountTitle.startsWith('cash in bank - ') ||
    accountTitle === 'check cashvoucher clearing' ||
    accountTitle === 'online payment clearing'
  );
}

function roundDisbursementVoucherAmount(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
