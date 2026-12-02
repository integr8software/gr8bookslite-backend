import { RevolvingFundDetailDto } from '../dto/revolving-fund-detail.dto';
import { RevolvingFundResponseDto } from '../dto/revolving-fund-response.dto';
import { RevolvingFundDetailWithRelations, RevolvingFundWithDetails } from '../types/revolving-fund-with-details.type';

export class RevolvingFundMapper {
  static toResponseDto(record: RevolvingFundWithDetails): RevolvingFundResponseDto {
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
          const disbursedSum = details.reduce((sum, d) => sum + (Number(d.netPayableAmount) || Number(d.grossAmount) || 0), 0);
          if (disbursedSum > 0) return disbursedSum;
        }
        return Number(record.amount);
      })(),
      disburseAmount: (() => {
        const details = record.details ?? [];
        if (details.length > 0) {
          const disbursedSum = details.reduce((sum, d) => sum + (Number(d.netPayableAmount) || Number(d.grossAmount) || 0), 0);
          if (disbursedSum > 0) return disbursedSum;
        }
        return Number(record.amount);
      })(),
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

  static toDetailDto(detail: RevolvingFundDetailWithRelations): RevolvingFundDetailDto {
    return {
      id: detail.id.toString(),
      lineNumber: detail.lineNumber,
      date: detail.date ? detail.date.toISOString().slice(0, 10) : undefined,
      partyId: detail.partyId?.toString() ?? undefined,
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
      vatType: detail.vatTypeTax?.taxCode ?? undefined,
      vatPercent: Number(detail.vatPercent),
      vatAmount: Number(detail.vatAmount),
      atcCode: detail.atcTax?.officialAtcCode ?? detail.atcTax?.taxCode ?? undefined,
      atcTreatment: detail.atcTreatment,
      atcRate: Number(detail.atcRate),
      atcAmount: Number(detail.atcAmount),
      disbursementTypeId: detail.disbursementTypeId?.toString() ?? undefined,
      disbursementTypeSnapshot: detail.disbursementTypeSnapshot ?? undefined,
      disbursementType: detail.disbursementType?.name ?? detail.disbursementTypeSnapshot ?? undefined,
      disbursementAccountId: detail.disbursementAccountId?.toString() ?? undefined,
      accountCodeSnapshot: detail.accountCodeSnapshot ?? undefined,
      accountTitleSnapshot: detail.accountTitleSnapshot ?? undefined,
      responsibilityCenterId: detail.responsibilityCenterId?.toString() ?? undefined,
      responsibilityCenterCodeSnapshot: detail.responsibilityCenterCodeSnapshot ?? undefined,
      responsibilityCenterSnapshot: detail.responsibilityCenterSnapshot ?? undefined,
      responsibilityCenterCode: detail.responsibilityCenter?.code ?? detail.responsibilityCenterCodeSnapshot ?? undefined,
      responsibilityCenter: detail.responsibilityCenter?.name ?? detail.responsibilityCenterSnapshot ?? undefined,
    };
  }
}
