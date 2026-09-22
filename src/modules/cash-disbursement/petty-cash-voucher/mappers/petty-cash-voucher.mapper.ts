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
      documentDate: record.documentDate.toISOString().slice(0, 10),
      partyId: record.partyId?.toString() ?? null,
      partyCodeSnapshot: record.partyCodeSnapshot,
      partyNameSnapshot: record.partyNameSnapshot,
      partyCode: record.party?.partyCodeNo ?? record.partyCodeSnapshot,
      partyName: record.party?.partyName ?? record.partyNameSnapshot,
      creditAccountId: record.creditAccountId?.toString() ?? null,
      accountId: record.creditAccountId?.toString() ?? null,
      accountCodeSnapshot: record.accountCodeSnapshot,
      accountCode: record.creditAccount?.accountCode ?? record.accountCodeSnapshot,
      responsibilityCenterId: record.responsibilityCenterId?.toString() ?? null,
      responsibilityCenterCodeSnapshot: record.responsibilityCenterCodeSnapshot,
      responsibilityCenterSnapshot: record.responsibilityCenterSnapshot,
      responsibilityCenterCode: record.responsibilityCenter?.code ?? record.responsibilityCenterCodeSnapshot,
      responsibilityCenter: record.responsibilityCenter?.name ?? record.responsibilityCenterSnapshot,
      projectCode: record.projectCode,
      projectName: record.projectName,
      currencyCode: record.currencyCode,
      currency: record.currencyCode,
      exchangeRate: Number(record.exchangeRate),
      amount: Number(record.amount),
      grossAmount: roundMoney(totals.grossAmount),
      vatAmount: roundMoney(totals.vatAmount),
      ewtAmount: roundMoney(totals.ewtAmount),
      cashReleased: roundMoney(totals.cashReleased),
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
      supplierCodeSnapshot: detail.supplierCodeSnapshot ?? undefined,
      supplierNameSnapshot: detail.supplierNameSnapshot ?? undefined,
      supplierCode: detail.party?.partyCodeNo ?? detail.supplierCodeSnapshot ?? undefined,
      supplierName: detail.party?.partyName ?? detail.supplierNameSnapshot ?? undefined,
      orNo: detail.orNo ?? undefined,
      tinNo: detail.tinNo ?? undefined,
      particulars: detail.particulars ?? undefined,
      remarks: detail.remarks ?? undefined,
      amount: Number(detail.amount),
      grossAmount: Number(detail.grossAmount),
      netAmount: Number(detail.netAmount),
      disburseAmount: Number(detail.disburseAmount),
      vatType: detail.vatType ?? undefined,
      vatPercent: Number(detail.vatPercent),
      vatAmount: Number(detail.vatAmount),
      ewtCode: detail.ewtCode ?? undefined,
      ewtPercent: Number(detail.ewtPercent),
      ewtAmount: Number(detail.ewtAmount),
      expenseType: detail.expenseType ?? undefined,
      responsibilityCenterId: detail.responsibilityCenterId?.toString() ?? undefined,
      responsibilityCenterCodeSnapshot: detail.responsibilityCenterCodeSnapshot ?? undefined,
      responsibilityCenterSnapshot: detail.responsibilityCenterSnapshot ?? undefined,
      responsibilityCenterCode: detail.responsibilityCenter?.code ?? detail.responsibilityCenterCodeSnapshot ?? undefined,
      responsibilityCenter: detail.responsibilityCenter?.name ?? detail.responsibilityCenterSnapshot ?? undefined,
    };
  }
}

export function calculatePettyCashVoucherAggregates(
  details: Array<Pick<PettyCashVoucherDetailWithRelations, 'grossAmount' | 'vatAmount' | 'ewtAmount' | 'disburseAmount'>>,
) {
  const totals = details.reduce(
    (result, detail) => ({
      grossAmount: result.grossAmount + Number(detail.grossAmount),
      vatAmount: result.vatAmount + Number(detail.vatAmount),
      ewtAmount: result.ewtAmount + Number(detail.ewtAmount),
      cashReleased: result.cashReleased + Number(detail.disburseAmount),
    }),
    { grossAmount: 0, vatAmount: 0, ewtAmount: 0, cashReleased: 0 },
  );

  return {
    grossAmount: roundMoney(totals.grossAmount),
    vatAmount: roundMoney(totals.vatAmount),
    ewtAmount: roundMoney(totals.ewtAmount),
    cashReleased: roundMoney(totals.cashReleased),
  };
}
