import { PcfRfCountSheetWithRelations } from '../prisma/pcf-rf-count-sheet.include';

const toDateText = (value: Date | null | undefined) => (value ? value.toISOString().slice(0, 10) : null);

export class PcfRfCountSheetMapper {
  static toResponseDto(record: PcfRfCountSheetWithRelations) {
    return {
      id: record.id.toString(),
      companyId: record.companyId,
      branchUnitId: record.branchUnitId,
      sheetNo: record.sheetNo,
      temporarySheetNo: record.temporarySheetNo,
      countDate: record.countDate.toISOString().slice(0, 10),
      countTime: record.countTime,
      fundType: record.fundType === 'REVOLVING_FUND' ? 'REVOLVING_FUND' : 'PETTY_CASH',
      custodianPartyId: record.custodianPartyId?.toString() ?? null,
      custodianCodeSnapshot: record.custodianCodeSnapshot ?? null,
      custodianNameSnapshot: record.custodianNameSnapshot,
      responsibilityCenterId: record.responsibilityCenterId?.toString() ?? null,
      responsibilityCenterCode: record.responsibilityCenterCodeSnapshot ?? null,
      responsibilityCenterName: record.responsibilityCenterSnapshot ?? null,
      attachments: Array.isArray(record.attachments) ? (record.attachments as Record<string, unknown>[]) : [],
      remarks: record.remarks ?? '',
      totalCashOnHand: Number(record.totalCashOnHand),
      totalUnreleasedChecks: Number(record.totalUnreleasedChecks),
      totalCashAndChecks: Number(record.totalCashAndChecks),
      totalOutstandingPcvs: Number(record.totalOutstandingPcvs),
      actualPettyCashOnHand: Number(record.actualPettyCashOnHand),
      authorizedFundAmount: Number(record.authorizedFundAmount),
      overShortAmount: Number(record.overShortAmount),
      status: record.status,
      createdByUserId: record.createdByUserId,
      updatedByUserId: record.updatedByUserId,
      approvedByUserId: record.approvedByUserId,
      approvedAt: record.approvedAt?.toISOString() ?? null,
      disapprovedAt: record.disapprovedAt?.toISOString() ?? null,
      cancelledAt: record.cancelledAt?.toISOString() ?? null,
      denominations: (record.denominations ?? []).map((d) => ({
        id: d.id.toString(),
        denomination: Number(d.denomination),
        kind: d.kind === 'BILL' || d.kind === 'COIN' ? d.kind : null,
        quantity: d.quantity,
        amount: Number(d.amount),
        sortOrder: d.sortOrder,
      })),
      checks: (record.checks ?? []).map((c) => ({
        id: c.id.toString(),
        dvId: c.dvId?.toString() ?? null,
        dvNo: c.dvNo ?? null,
        checkDate: toDateText(c.checkDate),
        bankName: c.bankName ?? '',
        checkNo: c.checkNo,
        payee: c.payeeName ?? '',
        bankPayee: c.bankPayee,
        amount: Number(c.amount),
      })),
      vouchers: (record.vouchers ?? []).map((v) => ({
        id: v.id.toString(),
        // Derived from the typed links; a row whose source was deleted falls back to the sheet's fund type.
        sourceModule: v.revolvingFundId ? 'RF' : v.pettyCashVoucherId ? 'PCV' : record.fundType === 'REVOLVING_FUND' ? 'RF' : 'PCV',
        sourceId: (v.pettyCashVoucherId ?? v.revolvingFundId)?.toString() ?? null,
        voucherNo: v.pcvNo,
        date: toDateText(v.pcvDate),
        // Rows saved before the pull only have the combined Payee / Particulars text.
        payee: v.payee ?? v.payeeParticulars ?? '',
        particulars: v.particulars ?? v.payeeParticulars ?? '',
        amount: Number(v.amount),
      })),
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt?.toISOString() ?? null,
    };
  }
}
