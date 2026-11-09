import { TaxpayerType } from '#gr8neo/prisma/core';
import { PartyClassification, PartyType } from '#gr8neo/prisma/books';
import { syncCompanyParty } from './company-party.seed';

jest.mock('./party-code.seed', () => ({ resolveSeedPartyCode: jest.fn().mockResolvedValue('PM000001') }));

describe('syncCompanyParty', () => {
  const company = {
    id: 57,
    name: 'Example Trading',
    legalName: 'Example Trading Inc.',
    taxpayerType: TaxpayerType.NON_INDIVIDUAL,
    organizationType: 'Non Stock',
    ownerFirstName: null,
    ownerMiddleName: null,
    ownerLastName: null,
    tin: '123456789',
    email: 'office@example.com',
    contactNumber: '+63 912 345 6789',
  };

  it('creates one company party with a PM code and the company profile', async () => {
    const tx = {
      party: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({}) },
      partyEntityType: { findFirst: jest.fn().mockResolvedValue({ id: 35n }) },
    };

    await syncCompanyParty(tx as never, company, 70);

    expect(tx.party.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        companyId: 57,
        isCompanyParty: true,
        partyCodeNo: 'PM000001',
        classification: PartyClassification.NON_INDIVIDUAL,
        partyEntityTypeId: 35n,
        partyName: 'Example Trading Inc.',
        partyTypes: [PartyType.VENDOR, PartyType.CUSTOMER],
        tin: '123456789',
      }),
    });
  });

  it('updates the existing party when onboarding details are saved again', async () => {
    const tx = {
      party: {
        findFirst: jest.fn().mockResolvedValue({ id: 81n, partyTypes: [] }),
        update: jest.fn().mockResolvedValue({}),
        create: jest.fn(),
      },
      partyEntityType: { findFirst: jest.fn().mockResolvedValue({ id: 35n }) },
    };

    await syncCompanyParty(tx as never, { ...company, legalName: 'Example Trading Corporation' });

    expect(tx.party.update).toHaveBeenCalledWith({
      where: { id: 81n },
      data: expect.objectContaining({ partyName: 'Example Trading Corporation', partyEntityTypeId: 35n, partyTypes: [PartyType.VENDOR, PartyType.CUSTOMER] }),
    });
    expect(tx.party.create).not.toHaveBeenCalled();
  });

  it('uses individual name fields for an individual taxpayer', async () => {
    const tx = { party: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({}) } };

    await syncCompanyParty(
      tx as never,
      {
        ...company,
        taxpayerType: TaxpayerType.INDIVIDUAL,
        ownerFirstName: 'Ana',
        ownerMiddleName: 'M.',
        ownerLastName: 'Santos',
      },
      70,
    );

    expect(tx.party.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        classification: PartyClassification.INDIVIDUAL,
        partyName: null,
        firstName: 'Ana',
        middleName: 'M.',
        lastName: 'Santos',
      }),
    });
  });
});
