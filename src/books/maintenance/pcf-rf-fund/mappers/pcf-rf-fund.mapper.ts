import { Prisma } from '#gr8neo/prisma/books';
import { CustodianPartySelect, partyDisplayName } from '../utils/pcf-rf-custodian.util';

export const PcfRfFundInclude = { custodianParty: { select: CustodianPartySelect } } satisfies Prisma.PcfRfFundInclude;
export type PcfRfFundWithRelations = Prisma.PcfRfFundGetPayload<{ include: typeof PcfRfFundInclude }>;

export class PcfRfFundMapper {
  static toResponseDto(record: PcfRfFundWithRelations) {
    return {
      id: record.id.toString(),
      fundType: record.fundType === 'REVOLVING_FUND' ? ('REVOLVING_FUND' as const) : ('PETTY_CASH' as const),
      fundCode: record.fundCode,
      fundName: record.fundName,
      custodianPartyId: record.custodianPartyId?.toString() ?? null,
      custodianName: record.custodianParty ? partyDisplayName(record.custodianParty) : '',
      authorizedAmount: Number(record.authorizedAmount),
      location: record.location,
      branchUnitId: record.branchUnitId,
      isActive: record.isActive,
      remarks: record.remarks ?? '',
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt?.toISOString() ?? null,
    };
  }
}
