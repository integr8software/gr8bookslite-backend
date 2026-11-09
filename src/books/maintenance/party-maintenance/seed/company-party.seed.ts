import type { TransactionNumberReferences } from '../../../system-administration/transaction-number-sequences/types/transaction-number-sequence-runtime.types';
import type { BooksSeedTransaction } from '../../../../prisma/books-seed-client';
import { CompanyUnitType, TaxpayerType } from '#gr8neo/prisma/core';
import { PartyClassification, PartyStatus, PartyType, Prisma } from '#gr8neo/prisma/books';
import { resolveSeedPartyCode } from './party-code.seed';

type CompanyPartyProfile = {
  id: number;
  name: string;
  legalName: string | null;
  taxpayerType: TaxpayerType | null;
  organizationType?: string | null;
  ownerFirstName: string | null;
  ownerMiddleName: string | null;
  ownerLastName: string | null;
  tin: string | null;
  email: string | null;
  contactNumber: string | null;
};

/** Keep the tenant's own party in sync with its company profile. */
export async function syncCompanyParty(
  tx: BooksSeedTransaction,
  company: CompanyPartyProfile,
  branchUnitId?: number,
  references?: TransactionNumberReferences,
) {
  const isIndividual = company.taxpayerType === TaxpayerType.INDIVIDUAL;
  const organizationType = company.organizationType?.trim();
  let partyEntityTypeId: bigint | null = null;
  if (!isIndividual && organizationType) {
    const entityType = await tx.partyEntityType.findFirst({
      where: { name: { equals: organizationType, mode: 'insensitive' }, classification: PartyClassification.NON_INDIVIDUAL, status: PartyStatus.ACTIVE },
      select: { id: true },
    });
    if (!entityType) throw new Error(`Active party entity type not found for organization type ${organizationType}.`);
    partyEntityTypeId = entityType.id;
  }
  const data = {
    classification: isIndividual ? PartyClassification.INDIVIDUAL : PartyClassification.NON_INDIVIDUAL,
    ...(isIndividual || organizationType ? { partyEntityTypeId } : {}),
    partyName: isIndividual ? null : company.legalName || company.name,
    firstName: isIndividual ? company.ownerFirstName : null,
    middleName: isIndividual ? company.ownerMiddleName : null,
    lastName: isIndividual ? company.ownerLastName : null,
    tin: company.tin,
    email: company.email,
    contactNo: company.contactNumber,
  };
  const partyFindFirstArgs1 = { where: { companyId: company.id, isCompanyParty: true } } satisfies Prisma.PartyFindFirstArgs;
  const findFirstParty1 = tx.party.findFirst<typeof partyFindFirstArgs1>;
  const existing = await findFirstParty1(partyFindFirstArgs1);
  if (existing) {
    const partyUpdateArgs2 = {
      where: { id: existing.id },
      data: { ...data, ...(existing.partyTypes.length === 0 ? { partyTypes: [PartyType.VENDOR, PartyType.CUSTOMER] } : {}) },
    } satisfies Prisma.PartyUpdateArgs;
    const updateParty2 = tx.party.update<typeof partyUpdateArgs2>;
    await updateParty2(partyUpdateArgs2);
    return;
  }

  let branchId = branchUnitId;
  if (branchId === undefined) {
    if (references) {
      const activeUnits = await references.units(company.id, true);
      branchId = activeUnits[0]?.id;
    } else if ('companyUnit' in tx) {
      branchId = (
        await (tx as any).companyUnit.findFirst({
          where: { companyId: company.id, type: CompanyUnitType.HEAD_OFFICE, isActive: true },
          select: { id: true },
        })
      )?.id;
    } else {
      throw new Error('A Core-verified head office is required for Books company provisioning.');
    }
  }
  if (!branchId) {
    throw new Error(`Active head office not found for company ${company.id}.`);
  }
  const partyCodeNo = await resolveSeedPartyCode(tx, company.id, branchId, references);

  const partyCreateArgs3 = {
    data: {
      companyId: company.id,
      isCompanyParty: true,
      partyCodeNo,
      partyTypes: [PartyType.VENDOR, PartyType.CUSTOMER],
      status: PartyStatus.ACTIVE,
      ...data,
    },
  } satisfies Prisma.PartyCreateArgs;
  const createParty3 = tx.party.create<typeof partyCreateArgs3>;
  await createParty3(partyCreateArgs3);
}
