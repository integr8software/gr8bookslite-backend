import { PettyCashVoucherDetailDto } from '../dto/petty-cash-voucher-detail.dto';
import { PettyCashVoucherResponseDto } from '../dto/petty-cash-voucher-response.dto';
import { PettyCashVoucherDetailWithRelations, PettyCashVoucherWithDetails } from '../types/petty-cash-voucher-with-details.type';
import { roundMoney } from '../../../../common/utils/money.util';

export class PettyCashVoucherMapper {
  static toResponseDto(record: PettyCashVoucherWithDetails): PettyCashVoucherResponseDto {
    const totals = calculatePettyCashVoucherAggregates(record.details ?? []);
    return {
      id: record.id.toString(),
      companyId: record.companyId,
      branchUnitId: record.branchUnitId,
      transactionNo: record.transactionNo,
      temporaryTransactionNo: record.temporaryTransactionNo,
      documentDate: record.documentDate.toISOString().slice(0, 10),
      partyId: record.partyId?.toString() ?? null,
      partyCodeSnapshot: record.partyCodeSnapshot,
      partyNameSnapshot: record.partyNameSnapshot,
      partyCode: record.party?.partyCodeNo ?? record.partyCodeSnapshot,
      partyName: record.party?.partyName ?? record.partyNameSnapshot,
      responsibilityCenterId: record.responsibilityCenterId?.toString() ?? null,
      responsibilityCenterCodeSnapshot: record.responsibilityCenterCodeSnapshot,
      responsibilityCenterSnapshot: record.responsibilityCenterSnapshot,
      responsibilityCenterCode: record.responsibilityCenter?.code ?? record.responsibilityCenterCodeSnapshot,
      responsibilityCenter: record.responsibilityCenter?.name ?? record.responsibilityCenterSnapshot,
      projectId: record.projectId?.toString() ?? null,
      projectCodeSnapshot: record.projectCodeSnapshot,
      projectNameSnapshot: record.projectNameSnapshot,
      projectCode: record.project?.projectCode ?? record.projectCodeSnapshot,
      projectName: record.project?.projectName ?? record.projectNameSnapshot,
      currencyCode: record.currencyCode,
      currency: record.currencyCode,
      exchangeRate: Number(record.exchangeRate),
      amount: Number(record.amount),
      grossAmount: roundMoney(totals.grossAmount),
      vatAmount: roundMoney(totals.vatAmount),
      atcAmount: roundMoney(totals.atcAmount),
      cashReleased: roundMoney(totals.cashReleased),
      fundId: record.fundId?.toString() ?? null,
      fundCode: record.fundCodeSnapshot,
      fundName: record.fundNameSnapshot,
      custodianPartyId: record.custodianPartyId?.toString() ?? null,
      custodianCode: record.custodianCodeSnapshot,
      custodianName: record.custodianNameSnapshot,
      releasedAt: record.releasedAt?.toISOString() ?? null,
      closedAt: record.closedAt?.toISOString() ?? null,
      openingSource: record.openingSource ?? null,
      fundAccountingMethod: record.fund?.accountingMethod ?? null,
      externalReferenceNo: record.externalReferenceNo ?? null,
      remarks: record.remarks,
      status: record.status,
      details: (record.details ?? []).map((detail) => this.toDetailDto(detail)),
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  static toDetailDto(detail: PettyCashVoucherDetailWithRelations): PettyCashVoucherDetailDto {
    return {
      id: detail.id.toString(),
      lineNumber: detail.lineNumber,
      date: detail.date ? detail.date.toISOString().slice(0, 10) : undefined,
      partyId: detail.partyId?.toString() ?? undefined,
      requestForPaymentId: detail.requestForPaymentId?.toString() ?? undefined,
      requestForPaymentDetailId: detail.requestForPaymentDetailId?.toString() ?? undefined,
      accountsPayableVoucherId: detail.accountsPayableVoucherId?.toString() ?? undefined,
      accountsPayableVoucherDetailId: detail.accountsPayableVoucherDetailId?.toString() ?? undefined,
      partyCodeSnapshot: detail.partyCodeSnapshot ?? undefined,
      partyNameSnapshot: detail.partyNameSnapshot ?? undefined,
      supplierCode: detail.party?.partyCodeNo ?? detail.partyCodeSnapshot ?? undefined,
      supplierName: detail.party?.partyName ?? detail.partyNameSnapshot ?? undefined,
      particulars: detail.particulars ?? undefined,
      grossAmount: Number(detail.grossAmount),
      netOfVatAmount: Number(detail.netOfVatAmount),
      netPayableAmount: Number(detail.netPayableAmount),
      vatTypeId: detail.vatTypeId ?? null,
      atcId: detail.atcId ?? null,
      atcTreatment: detail.atcTreatment,
      vatType: detail.vatTypeTax?.taxCode ?? undefined,
      vatPercent: Number(detail.vatPercent),
      vatAmount: Number(detail.vatAmount),
      atcCode: detail.atcTax?.officialAtcCode ?? detail.atcTax?.taxCode ?? undefined,
      atcRate: Number(detail.atcRate),
      atcAmount: Number(detail.atcAmount),
      disbursementTypeId: detail.disbursementTypeId?.toString() ?? undefined,
      disbursementTypeSnapshot: detail.disbursementTypeSnapshot ?? undefined,
      disbursementAccountId: detail.disbursementAccountId?.toString() ?? undefined,
      accountCodeSnapshot: detail.accountCodeSnapshot ?? undefined,
      accountTitleSnapshot: detail.accountTitleSnapshot ?? undefined,
      disbursementType: detail.disbursementType?.name ?? detail.disbursementTypeSnapshot ?? undefined,
      responsibilityCenterId: detail.responsibilityCenterId?.toString() ?? undefined,
      responsibilityCenterCodeSnapshot: detail.responsibilityCenterCodeSnapshot ?? undefined,
      responsibilityCenterSnapshot: detail.responsibilityCenterSnapshot ?? undefined,
      responsibilityCenterCode: detail.responsibilityCenter?.code ?? detail.responsibilityCenterCodeSnapshot ?? undefined,
      responsibilityCenter: detail.responsibilityCenter?.name ?? detail.responsibilityCenterSnapshot ?? undefined,
    };
  }
}

export function calculatePettyCashVoucherAggregates(
  details: Array<Pick<PettyCashVoucherDetailWithRelations, 'grossAmount' | 'vatAmount' | 'atcAmount' | 'netPayableAmount'>>,
) {
  const totals = details.reduce(
    (result, detail) => ({
      grossAmount: result.grossAmount + Number(detail.grossAmount),
      vatAmount: result.vatAmount + Number(detail.vatAmount),
      atcAmount: result.atcAmount + Number(detail.atcAmount),
      cashReleased: result.cashReleased + Number(detail.netPayableAmount),
    }),
    { grossAmount: 0, vatAmount: 0, atcAmount: 0, cashReleased: 0 },
  );

  return {
    grossAmount: roundMoney(totals.grossAmount),
    vatAmount: roundMoney(totals.vatAmount),
    atcAmount: roundMoney(totals.atcAmount),
    cashReleased: roundMoney(totals.cashReleased),
  };
}
