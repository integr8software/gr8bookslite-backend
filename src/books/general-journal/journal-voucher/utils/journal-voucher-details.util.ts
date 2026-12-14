import { BadRequestException } from '@nestjs/common';
import { ChartAccountStatus, Prisma, JournalVoucherDetail } from '#gr8neo/prisma/books';
import type { JournalVoucherSourceDetailDto } from '../dto/create-journal-voucher.dto';

export function journalVoucherSourceDetails(voucher: { details?: JournalVoucherDetail[] }): JournalVoucherSourceDetailDto[] {
  if (!voucher.details?.length) return [];
  return [...voucher.details]
    .sort((a, b) => a.lineNumber - b.lineNumber)
    .map((row) => ({
      id: row.clientRowId ?? row.id.toString(),
      detailId: row.id.toString(),
      date: row.date?.toISOString().slice(0, 10),
      source: row.source,
      voucherNo: row.voucherNo,
      maintenanceTypeId: (row.serviceId ?? row.disbursementTypeId ?? row.collectionTypeId)?.toString() ?? '',
      maintenanceTypeSource: row.maintenanceTypeSource ?? '',
      maintenanceTypeName: row.maintenanceTypeSnapshot ?? '',
      accountCode: row.accountCodeSnapshot ?? '',
      accountTitle: row.accountTitleSnapshot ?? '',
      partyId: row.partyId?.toString(),
      partyCode: row.partyCodeSnapshot ?? '',
      partyName: row.partyNameSnapshot ?? '',
      responsibilityCenterId: row.responsibilityCenterId?.toString(),
      responsibilityCenter: row.responsibilityCenterSnapshot ?? '',
      grossAmount: Number(row.grossAmount),
      vatType: row.vatTypeId?.toString() ?? row.vatTypeSnapshot ?? '',
      vatPercent: Number(row.vatPercent),
      vatAmount: Number(row.vatAmount),
      netOfVat: Number(row.netOfVatAmount),
      atc: row.atcId?.toString() ?? row.atcSnapshot ?? '',
      atcTreatment: row.atcTreatment as JournalVoucherSourceDetailDto['atcTreatment'],
      atcPercent: Number(row.atcRate),
      atcAmount: Number(row.atcAmount),
      netPayableAmount: Number(row.netPayableAmount),
      particulars: row.particulars ?? '',
      referenceNo: row.referenceNo ?? '',
      debit: Number(row.debit),
      credit: Number(row.credit),
    }));
}

export async function buildJournalVoucherDetails(tx: Prisma.TransactionClient, companyId: number, branchUnitId: number, rows: JournalVoucherSourceDetailDto[]) {
  const id = (value?: string) => (value && /^[1-9]\d*$/.test(value) ? BigInt(value) : undefined);
  const identifiers = rows.map((row) => row.id).filter(Boolean);
  if (new Set(identifiers).size !== identifiers.length) throw new BadRequestException('Journal Voucher detail row identifiers must be unique.');
  // Copy From links by id: each copied line keeps a foreign key to its Cash or Disbursement Voucher.
  const sourceVoucherIds = new Map<string, bigint | null>();
  for (const row of rows) {
    const voucherNo = row.voucherNo?.trim();
    if ((row.source !== 'CV' && row.source !== 'DV') || !voucherNo) continue;
    const key = `${row.source}:${voucherNo.toLowerCase()}`;
    if (sourceVoucherIds.has(key)) continue;
    const where = { companyId, branchUnitId, transactionNo: { equals: voucherNo, mode: 'insensitive' as const }, deletedAt: null };
    const voucher =
      row.source === 'CV'
        ? await tx.cashVoucher.findFirst({ where, select: { id: true } })
        : await tx.disbursementVoucher.findFirst({ where, select: { id: true } });
    sourceVoucherIds.set(key, voucher?.id ?? null);
  }
  const sourceVoucherId = (row: JournalVoucherSourceDetailDto) =>
    row.voucherNo?.trim() ? (sourceVoucherIds.get(`${row.source}:${row.voucherNo.trim().toLowerCase()}`) ?? null) : null;
  return Promise.all(
    rows.map(async (row, index) => {
      const account = row.accountCode
        ? await tx.chartAccount.findFirst({ where: { companyId, accountCode: row.accountCode, deletedAt: null, status: ChartAccountStatus.ACTIVE } })
        : null;
      const party =
        row.partyId || row.partyCode || row.partyName
          ? await tx.party.findFirst({
              where: {
                companyId,
                deletedAt: null,
                ...(row.partyId ? { id: id(row.partyId) ?? -1n } : row.partyCode ? { partyCodeNo: row.partyCode } : { partyName: row.partyName }),
              },
            })
          : null;
      const center =
        row.responsibilityCenterId || row.responsibilityCenter
          ? await tx.responsibilityCenter.findFirst({
              where: {
                companyId,
                deletedAt: null,
                ...(row.responsibilityCenterId ? { id: id(row.responsibilityCenterId) ?? -1n } : { name: row.responsibilityCenter }),
              },
            })
          : null;
      const maintenanceId = id(row.maintenanceTypeId);
      const service =
        maintenanceId && row.maintenanceTypeSource === 'SERVICE'
          ? await tx.serviceMaintenance.findFirst({ where: { id: maintenanceId, companyId, deletedAt: null } })
          : null;
      const disbursementType =
        maintenanceId && row.maintenanceTypeSource === 'DISBURSEMENT'
          ? await tx.disbursementType.findFirst({ where: { id: maintenanceId, companyId, deletedAt: null } })
          : null;
      const collectionType =
        maintenanceId && row.maintenanceTypeSource === 'COLLECTION'
          ? await tx.collectionType.findFirst({ where: { id: maintenanceId, companyId, deletedAt: null } })
          : null;
      const typeName = service?.serviceName ?? disbursementType?.name ?? collectionType?.name;
      if (
        (row.accountCode && !account) ||
        ((row.partyId || row.partyCode) && !party) ||
        (row.responsibilityCenterId && !center) ||
        (row.maintenanceTypeId && typeName === undefined)
      )
        throw new BadRequestException('Journal Voucher detail references must belong to the active company and maintenance category.');
      const maintenanceAccountId = service?.revenueCoaId ?? service?.expenseCoaId ?? disbursementType?.expenseCoaId ?? collectionType?.revenueCoaId;
      if (account && typeName !== undefined && maintenanceAccountId !== account.id)
        throw new BadRequestException('Journal Voucher detail account must match its maintenance selection.');
      const tax = async (value?: string) => {
        if (!value) return null;
        const keyed = await tx.tax.findFirst({ where: { sourceKey: value } });
        if (keyed) return keyed;
        if (/^[1-9]\d*$/.test(value) && Number(value) <= 2147483647) {
          const numbered = await tx.tax.findFirst({ where: { id: Number(value) } });
          if (numbered) return numbered;
        }
        const matches = await tx.tax.findMany({ where: { taxCode: value }, take: 2 });
        return matches.length === 1 ? matches[0] : null;
      };
      const vat = await tax(row.vatType);
      const atc = await tax(row.atc);
      if ((row.vatType && !vat) || (row.atc && !atc)) throw new BadRequestException('Select a valid Journal Voucher tax code.');
      return {
        companyId,
        branchUnitId,
        lineNumber: index + 1,
        clientRowId: row.id ?? null,
        source: row.source,
        voucherNo: row.voucherNo,
        cashVoucherId: row.source === 'CV' ? sourceVoucherId(row) : null,
        disbursementVoucherId: row.source === 'DV' ? sourceVoucherId(row) : null,
        date: row.date ? new Date(row.date) : null,
        partyId: party?.id ?? null,
        partyCodeSnapshot: party?.partyCodeNo ?? row.partyCode ?? null,
        partyNameSnapshot: party
          ? (party.classification === 'NON_INDIVIDUAL'
              ? party.tradeName || party.partyName
              : [party.firstName, party.middleName, party.lastName, party.suffixName].filter(Boolean).join(' ') || party.partyName) ||
            row.partyName ||
            null
          : (row.partyName ?? null),
        responsibilityCenterId: center?.id ?? null,
        responsibilityCenterCodeSnapshot: center?.code ?? null,
        responsibilityCenterSnapshot: center?.name ?? row.responsibilityCenter ?? null,
        maintenanceTypeSource: row.maintenanceTypeSource ?? null,
        maintenanceTypeSnapshot: typeName ?? row.maintenanceTypeName,
        disbursementTypeId: disbursementType?.id ?? null,
        collectionTypeId: collectionType?.id ?? null,
        serviceId: service?.id ?? null,
        accountId: account?.id ?? null,
        accountCodeSnapshot: account?.accountCode ?? row.accountCode,
        accountTitleSnapshot: account?.accountTitle ?? row.accountTitle,
        grossAmount: row.grossAmount ?? 0,
        vatTypeId: vat?.id ?? null,
        vatTypeSnapshot: row.vatType ?? null,
        vatPercent: row.vatPercent ?? 0,
        vatAmount: row.vatAmount ?? 0,
        netOfVatAmount: row.netOfVat ?? 0,
        atcId: atc?.id ?? null,
        atcSnapshot: row.atc ?? null,
        atcTreatment: row.atcTreatment || 'None',
        atcRate: row.atcPercent ?? 0,
        atcAmount: row.atcAmount ?? 0,
        netPayableAmount: row.netPayableAmount ?? 0,
        particulars: row.particulars ?? null,
        referenceNo: row.referenceNo ?? null,
        debit: row.debit,
        credit: row.credit,
      };
    }),
  );
}
