import { booksPersistence } from '../../../../../test/helpers/books-persistence';
import { BadRequestException } from '@nestjs/common';
import { PartyClassification, PartyStatus, PartyType, Prisma } from '#gr8neo/prisma/books';
import { PartyInclude } from '../prisma/party.include';
import { PartyLookupService } from './party-lookup.service';

describe('PartyLookupService', () => {
  const prisma = {
    cashAdvanceDetail: {
      groupBy: jest.fn(),
    },
    party: {
      findMany: jest.fn(),
    },
  };
  const service = new PartyLookupService(...booksPersistence(prisma));

  const basicParty = {
    id: 51n,
    partyCodeNo: 'EMP-00051',
    classification: PartyClassification.INDIVIDUAL,
    partyTypes: [PartyType.EMPLOYEE],
    partyName: null,
    tradeName: null,
    firstName: ' Ada ',
    middleName: 'M.',
    lastName: 'Lovelace',
    suffixName: null,
    contactPerson: null,
    email: 'ada@example.com',
    contactNo: null,
    status: PartyStatus.ACTIVE,
    cashAdvanceLimit: new Prisma.Decimal('1500.50'),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.cashAdvanceDetail.groupBy.mockResolvedValue([]);
    prisma.party.findMany.mockResolvedValue([basicParty]);
  });

  it('filters basic options and serializes cash advance values', async () => {
    const result = await service.findOptions({
      companyId: 11,
      query: {
        partyTypes: ' employee,EMPLOYEE ',
        match: 'all',
        search: ' ada ',
      },
    });

    expect(prisma.party.findMany).toHaveBeenCalledWith({
      where: {
        companyId: 11,
        deletedAt: null,
        status: PartyStatus.ACTIVE,
        pendingUserVerification: false,
        partyTypes: { hasEvery: [PartyType.EMPLOYEE] },
        OR: [
          { partyCodeNo: { contains: 'ada', mode: 'insensitive' } },
          { partyName: { contains: 'ada', mode: 'insensitive' } },
          { tradeName: { contains: 'ada', mode: 'insensitive' } },
          { firstName: { contains: 'ada', mode: 'insensitive' } },
          { middleName: { contains: 'ada', mode: 'insensitive' } },
          { lastName: { contains: 'ada', mode: 'insensitive' } },
          { contactPerson: { contains: 'ada', mode: 'insensitive' } },
          { email: { contains: 'ada', mode: 'insensitive' } },
          { contactNo: { contains: 'ada', mode: 'insensitive' } },
        ],
      },
      orderBy: [{ partyName: 'asc' }, { lastName: 'asc' }, { firstName: 'asc' }, { partyCodeNo: 'asc' }],
      select: {
        id: true,
        partyCodeNo: true,
        classification: true,
        partyTypes: true,
        partyName: true,
        tradeName: true,
        firstName: true,
        middleName: true,
        lastName: true,
        suffixName: true,
        contactPerson: true,
        email: true,
        contactNo: true,
        status: true,
        cashAdvanceLimit: true,
      },
    });
    expect(result).toEqual([
      expect.objectContaining({
        id: '51',
        name: 'Ada M. Lovelace',
        cashAdvanceLimit: '1500.5',
        cashAdvanceBalance: '1500.5',
        totalCashAdvance: '0.00',
        availableCashAdvance: '1500.50',
      }),
    ]);
  });

  it('includes active cash advance totals and the remaining available amount', async () => {
    prisma.cashAdvanceDetail.groupBy.mockResolvedValue([
      {
        partyId: 51n,
        _sum: { amount: new Prisma.Decimal('400.25') },
      },
    ]);

    const result = await service.findOptions({ companyId: 11, query: {} });

    expect(result[0]).toEqual(
      expect.objectContaining({
        cashAdvanceLimit: '1500.5',
        totalCashAdvance: '400.25',
        availableCashAdvance: '1100.25',
        cashAdvanceBalance: '1100.25',
      }),
    );
  });

  it('adds approved commitments and pending requests for the same employee', async () => {
    prisma.cashAdvanceDetail.groupBy.mockResolvedValue([
      { partyId: 51n, _sum: { amount: new Prisma.Decimal('1000'), approvedAmount: new Prisma.Decimal('300') } },
      { partyId: 51n, _sum: { amount: new Prisma.Decimal('100'), approvedAmount: null } },
    ]);
    const result = await service.findOptions({ companyId: 11, query: {} });
    expect(result[0]).toMatchObject({ totalCashAdvance: '400.00', availableCashAdvance: '1100.50' });
  });

  it('uses party name as the option label before trade name for non-individual parties', async () => {
    prisma.party.findMany.mockResolvedValue([
      {
        ...basicParty,
        classification: PartyClassification.NON_INDIVIDUAL,
        partyName: 'ASD',
        tradeName: 'Pacific Office Supplies Inc.',
        firstName: null,
        middleName: null,
        lastName: null,
      },
    ]);

    const result = await service.findOptions({ companyId: 11, query: {} });

    expect(result[0]).toEqual(
      expect.objectContaining({
        name: 'ASD',
        partyCodeNo: 'EMP-00051',
      }),
    );
  });

  it('returns empty cash advance values when no limit is configured', async () => {
    prisma.party.findMany.mockResolvedValue([{ ...basicParty, cashAdvanceLimit: null }]);

    const result = await service.findOptions({ companyId: 11, query: {} });

    expect(result[0]).toEqual(
      expect.objectContaining({
        cashAdvanceLimit: '',
        cashAdvanceBalance: '',
      }),
    );
  });

  it('includes cash advance values in complete options', async () => {
    prisma.party.findMany.mockResolvedValue([
      {
        ...basicParty,
        partyEntityType: null,
        addresses: [],
        defaultReceivableAccountId: null,
        customerAdvanceAccountId: null,
        defaultPayableAccountId: null,
        vendorAdvanceAccountId: null,
        employeeAdvanceAccountId: null,
        employeeAdvanceDisbursementTypeId: 901n,
        employeePayableDisbursementTypeId: 902n,
        defaultReceivableAccount: null,
        customerAdvanceAccount: null,
        defaultPayableAccount: null,
        vendorAdvanceAccount: null,
        employeeAdvanceAccount: null,
        employeeAdvanceDisbursementType: {
          expenseCoa: { id: 801n, accountCode: '1010103004', accountTitle: 'Advances to Employees' },
        },
        employeePayableDisbursementType: {
          expenseCoa: { id: 82n, accountCode: '2010004005', accountTitle: 'Due to Employees' },
        },
        termId: null,
        term: null,
        defaultResponsibilityCenterId: 101n,
        defaultResponsibilityCenter: { name: 'IT Department' },
        defaultPaymentTypeId: 202n,
        defaultPaymentType: { name: 'Bank Transfer' },
        defaultBankAccountId: 303n,
        defaultBank: 'BPI',
        defaultBankAccountNo: '9876543210',
        defaultBankAccount: { bankName: 'BDO Unibank', accountNumber: '1234567890' },
        honorific: null,
        gender: null,
        civilStatus: null,
        nationality: null,
        memberRegistrationDate: null,
        tin: null,
        atcCode: null,
        landline: null,
      },
    ]);

    const result = await service.findOptions({
      companyId: 11,
      query: { detail: 'complete' },
    });

    expect(prisma.party.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        include: PartyInclude,
      }),
    );
    expect(result[0]).toEqual(
      expect.objectContaining({
        cashAdvanceLimit: '1500.5',
        cashAdvanceBalance: '1500.5',
        employeeAdvanceAccount: '901',
        employeePayableAccount: '902',
        accountingAccounts: expect.objectContaining({
          employeeAdvanceAccount: { id: '801', accountCode: '1010103004', accountTitle: 'Advances to Employees' },
          employeePayableAccount: { id: '82', accountCode: '2010004005', accountTitle: 'Due to Employees' },
        }),
        defaultResponsibilityCenterId: '101',
        defaultResponsibilityCenterName: 'IT Department',
        defaultPaymentTypeId: '202',
        defaultPaymentTypeName: 'Bank Transfer',
        defaultBank: 'BPI',
        defaultBankAccountNo: '9876543210',
      }),
    );
  });

  it('rejects an unsupported party type before querying the database', async () => {
    await expect(
      service.findOptions({
        companyId: 11,
        query: { partyType: 'unsupported' },
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.party.findMany).not.toHaveBeenCalled();
  });
});
