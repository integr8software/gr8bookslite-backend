import { CompanyUnitType, PartyClassification, PartyStatus, Prisma, TaxpayerType } from '@prisma/client';
import { resolveSeedPartyCode } from './party-code.seed';

type CompanyPartyProfile = {
  id: number;
  name: string;
  legalName: string | null;
  taxpayerType: TaxpayerType | null;
  ownerFirstName: string | null;
  ownerMiddleName: string | null;
  ownerLastName: string | null;
  tin: string | null;
  email: string | null;
  contactNumber: string | null;
};

/** Keep the tenant's own party in sync with its company profile. */
export async function syncCompanyParty(tx: Prisma.TransactionClient, company: CompanyPartyProfile, branchUnitId?: number) {
  const isIndividual = company.taxpayerType === TaxpayerType.INDIVIDUAL;
  const data = {
    classification: isIndividual ? PartyClassification.INDIVIDUAL : PartyClassification.NON_INDIVIDUAL,
    partyName: isIndividual ? null : company.legalName || company.name,
    firstName: isIndividual ? company.ownerFirstName : null,
    middleName: isIndividual ? company.ownerMiddleName : null,
    lastName: isIndividual ? company.ownerLastName : null,
    tin: company.tin,
    email: company.email,
    contactNo: company.contactNumber,
  };
  const existing = await tx.party.findFirst({ where: { companyId: company.id, isCompanyParty: true } });
  if (existing) {
    await tx.party.update({ where: { id: existing.id }, data });
    return;
  }

  const branchId =
    branchUnitId ??
    (
      await tx.companyUnit.findFirst({
        where: { companyId: company.id, type: CompanyUnitType.HEAD_OFFICE, isActive: true },
        select: { id: true },
      })
    )?.id;
  if (!branchId) {
    throw new Error(`Active head office not found for company ${company.id}.`);
  }
  const partyCodeNo = await resolveSeedPartyCode(tx, company.id, branchId);

  await tx.party.create({
    data: {
      companyId: company.id,
      isCompanyParty: true,
      partyCodeNo,
      partyTypes: [],
      status: PartyStatus.ACTIVE,
      ...data,
    },
  });
}
