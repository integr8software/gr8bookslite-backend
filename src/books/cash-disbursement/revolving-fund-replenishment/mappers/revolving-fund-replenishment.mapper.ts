import { RevolvingFundReplenishmentDetailDto } from '../dto/revolving-fund-replenishment-detail.dto';
import { RevolvingFundReplenishmentResponseDto } from '../dto/revolving-fund-replenishment-response.dto';
import { RevolvingFundReplenishmentDetailWithRelations, RevolvingFundReplenishmentWithDetails } from '../types/revolving-fund-replenishment-with-details.type';

export class RevolvingFundReplenishmentMapper {
  static toResponseDto(record: RevolvingFundReplenishmentWithDetails): RevolvingFundReplenishmentResponseDto {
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
      exchangeRate: Number(record.exchangeRate),
      amount: (() => {
        const details = record.details ?? [];
        if (details.length > 0) {
          const disbursedSum = details.reduce((sum, d) => sum + (Number(d.netPayableAmount) || 0), 0);
          if (disbursedSum > 0) return disbursedSum;
        }
        return Number(record.amount);
      })(),
      disburseAmount: (() => {
        const details = record.details ?? [];
        if (details.length > 0) {
          const disbursedSum = details.reduce((sum, d) => sum + (Number(d.netPayableAmount) || 0), 0);
          if (disbursedSum > 0) return disbursedSum;
        }
        return Number(record.amount);
      })(),
      fundId: record.fundId?.toString() ?? null,
      fundCode: record.fundCodeSnapshot,
      fundName: record.fundNameSnapshot,
      closedAt: record.closedAt?.toISOString() ?? null,
      remarks: record.remarks,
      status: record.status,
      details: (record.details ?? []).map((detail) => this.toDetailDto(detail)),
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  static toDetailDto(detail: RevolvingFundReplenishmentDetailWithRelations): RevolvingFundReplenishmentDetailDto {
    return {
      id: detail.id.toString(),
      lineNumber: detail.lineNumber,
      revolvingFundDate: detail.revolvingFundDate ? detail.revolvingFundDate.toISOString().slice(0, 10) : undefined,
      date: detail.revolvingFundDate ? detail.revolvingFundDate.toISOString().slice(0, 10) : undefined,
      revolvingFundNo: detail.revolvingFundNo ?? undefined,
      revolvingFundId: detail.revolvingFundId?.toString() ?? undefined,
      voucherNo: detail.revolvingFundNo ?? undefined,
      custodianPartyId: detail.custodianPartyId?.toString() ?? undefined,
      custodianCodeSnapshot: detail.custodianCodeSnapshot ?? undefined,
      custodianNameSnapshot: detail.custodianNameSnapshot ?? undefined,
      custodianCode: detail.custodianParty?.partyCodeNo ?? detail.custodianCodeSnapshot ?? undefined,
      custodianName: detail.custodianParty?.partyName ?? detail.custodianNameSnapshot ?? undefined,
      supplierPartyId: detail.supplierPartyId?.toString() ?? undefined,
      supplierCodeSnapshot: detail.supplierCodeSnapshot ?? undefined,
      supplierNameSnapshot: detail.supplierNameSnapshot ?? undefined,
      supplierCode: detail.supplierParty?.partyCodeNo ?? detail.supplierCodeSnapshot ?? undefined,
      supplierName: detail.supplierParty?.partyName ?? detail.supplierNameSnapshot ?? undefined,
      particulars: detail.particulars ?? undefined,
      disbursementTypeId: detail.disbursementTypeId?.toString() ?? undefined,
      disbursementTypeSnapshot: detail.disbursementTypeSnapshot ?? undefined,
      disbursementType: detail.disbursementType?.name ?? detail.disbursementTypeSnapshot ?? undefined,
      disbursementAccountId: detail.disbursementAccountId?.toString() ?? undefined,
      accountCodeSnapshot: detail.accountCodeSnapshot ?? undefined,
      accountTitleSnapshot: detail.accountTitleSnapshot ?? undefined,
      grossAmount: Number(detail.grossAmount),
      netOfVatAmount: Number(detail.netOfVatAmount),
      vatTypeId: detail.vatTypeId ?? null,
      atcId: detail.atcId ?? null,
      vatType: detail.vatTypeTax?.taxCode ?? undefined,
      vatPercent: Number(detail.vatPercent),
      vatAmount: Number(detail.vatAmount),
      atcCode: detail.atcTax?.officialAtcCode ?? detail.atcTax?.taxCode ?? undefined,
      atcTreatment: detail.atcTreatment,
      atcRate: Number(detail.atcRate),
      atcAmount: Number(detail.atcAmount),
      netPayableAmount: Number(detail.netPayableAmount),
      responsibilityCenterId: detail.responsibilityCenterId?.toString() ?? undefined,
      responsibilityCenterCodeSnapshot: detail.responsibilityCenterCodeSnapshot ?? undefined,
      responsibilityCenterSnapshot: detail.responsibilityCenterSnapshot ?? undefined,
      responsibilityCenterCode: detail.responsibilityCenter?.code ?? detail.responsibilityCenterCodeSnapshot ?? undefined,
      responsibilityCenter: detail.responsibilityCenter?.name ?? detail.responsibilityCenterSnapshot ?? undefined,
    };
  }
}
