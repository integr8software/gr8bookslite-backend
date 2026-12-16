import { booksPersistence } from '../../../test/helpers/books-persistence';
import { NotFoundException } from '@nestjs/common';
import { PartyClassification, PartyStatus, PartyType } from '#gr8neo/prisma/books';
import { PartiesService } from './parties.service';

describe('PartiesService party ownership', () => {
  function createService() {
    const prisma = {
      party: {
        findFirst: jest.fn(),
      },
    };

    return { prisma, service: new PartiesService(...booksPersistence(prisma), {} as never) };
  }

  it('resolves a party only inside the active company', async () => {
    const { prisma, service } = createService();
    const party = {
      id: 51n,
      companyId: 11,
      partyCodeNo: 'CUS-00051',
      classification: PartyClassification.NON_INDIVIDUAL,
      partyTypes: [PartyType.CUSTOMER],
      partyName: 'Acme Retail Corporation',
      status: PartyStatus.ACTIVE,
      deletedAt: null,
    };
    prisma.party.findFirst.mockResolvedValue(party);

    await expect(callPrivate(service, 'findPartyOrThrow', 11, 51n)).resolves.toBe(party);
    expect(prisma.party.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 51n, companyId: 11, deletedAt: null, pendingUserVerification: false },
      }),
    );
  });

  it('rejects a party outside the active company catalog', async () => {
    const { prisma, service } = createService();
    prisma.party.findFirst.mockResolvedValue(null);

    await expect(callPrivate(service, 'findPartyOrThrow', 11, 99n)).rejects.toThrow(NotFoundException);
  });

  it('validates that the responsibility center belongs to the company', async () => {
    const prisma = {
      responsibilityCenter: {
        findFirst: jest.fn().mockResolvedValue({ id: 5n }),
      },
    };
    const service = new PartiesService(...booksPersistence(prisma), {} as never);

    await expect(callPrivate(service, 'ensureResponsibilityCenterBelongsToCompany', 11, 5n)).resolves.toBeUndefined();
    expect(prisma.responsibilityCenter.findFirst).toHaveBeenCalledWith({
      where: { id: 5n, companyId: 11, deletedAt: null },
      select: { id: true },
    });
  });

  it('rejects an invalid responsibility center', async () => {
    const prisma = {
      responsibilityCenter: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };
    const service = new PartiesService(...booksPersistence(prisma), {} as never);

    await expect(callPrivate(service, 'ensureResponsibilityCenterBelongsToCompany', 11, 99n)).rejects.toThrow('Selected responsibility center does not exist.');
  });

  it('validates that the payment type belongs to the company', async () => {
    const prisma = {
      paymentType: {
        findFirst: jest.fn().mockResolvedValue({ id: 7n }),
      },
    };
    const service = new PartiesService(...booksPersistence(prisma), {} as never);

    await expect(callPrivate(service, 'ensurePaymentTypeBelongsToCompany', 11, 7n)).resolves.toBeUndefined();
    expect(prisma.paymentType.findFirst).toHaveBeenCalledWith({
      where: { id: 7n, companyId: 11, deletedAt: null },
      select: { id: true },
    });
  });

  it('rejects an invalid payment type', async () => {
    const prisma = {
      paymentType: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };
    const service = new PartiesService(...booksPersistence(prisma), {} as never);

    await expect(callPrivate(service, 'ensurePaymentTypeBelongsToCompany', 11, 99n)).rejects.toThrow('Selected payment type does not exist.');
  });

  it('requires only the payable accounting default for Employee parties', () => {
    const { service } = createService();
    const validateParty = (service as unknown as { validateParty: (party: unknown, deferEmployeePayable?: boolean) => void }).validateParty.bind(service);
    const employee = {
      partyCodeNo: 'PM000001',
      partyTypes: [PartyType.EMPLOYEE],
      classification: PartyClassification.INDIVIDUAL,
      firstName: 'Jane',
      lastName: 'Smith',
      employeePayableAccount: null,
    };

    expect(() => validateParty(employee)).toThrow('Default Employee Payable Account is required.');
    expect(() => validateParty({ ...employee, employeePayableAccount: '82' })).not.toThrow();
    // Accounting Setup imports employees before Finish creates the Employee Payable disbursement type.
    expect(() => validateParty(employee, true)).not.toThrow();
  });

  it.each(['employeePayableAccount'])('validates %s as a Disbursement Type linked to any company posting account', async (field) => {
    const prisma = {
      chartAccount: { findMany: jest.fn().mockResolvedValue([]) },
      disbursementType: { findFirst: jest.fn().mockResolvedValue({ id: 902n }) },
    };
    const service = new PartiesService(...booksPersistence(prisma), {} as never);
    const employee = { partyTypes: [PartyType.EMPLOYEE], [field]: '902' };

    await expect(callPrivate(service, 'ensurePartyChartAccounts', 11, employee)).resolves.toBeUndefined();
    expect(prisma.chartAccount.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: { in: [] } }) }));
    expect(prisma.disbursementType.findFirst).toHaveBeenCalledWith({
      where: {
        id: 902n,
        companyId: 11,
        status: 'ACTIVE',
        expenseCoa: { companyId: 11, status: 'ACTIVE', deletedAt: null, isPostingAccount: true },
      },
      select: { id: true },
    });

    prisma.disbursementType.findFirst.mockResolvedValue(null);
    await expect(callPrivate(service, 'ensurePartyChartAccounts', 11, employee)).rejects.toThrow('Select an active Disbursement Type from this company.');
  });

  it('clears a field sent as null on edit and keeps a field that is omitted', () => {
    const { service } = createService();
    const current = {
      partyCodeNo: 'PM000001',
      classification: PartyClassification.NON_INDIVIDUAL,
      partyEntityType: null,
      partyTypes: [PartyType.VENDOR],
      status: PartyStatus.ACTIVE,
      partyName: 'Acme Supplies',
      tin: '123-456-789-000',
      atcCode: 'WC158',
      termId: 3n,
      defaultPayableAccountId: 44n,
      cashAdvanceLimit: null,
      memberRegistrationDate: null,
      email: 'ap@acme.test',
      addresses: [],
      purchaseType: [],
    };
    const mergePartyDto = (service as unknown as { mergePartyDto: (current: unknown, dto: unknown) => Record<string, unknown> }).mergePartyDto.bind(service);

    const merged = mergePartyDto(current, { tin: null, termId: null, defaultPayableAccount: null });

    expect(merged).toMatchObject({ tin: '', termId: '', defaultPayableAccount: '', atcCode: 'WC158', email: 'ap@acme.test', partyName: 'Acme Supplies' });
  });
});

function callPrivate(service: PartiesService, methodName: string, ...args: unknown[]) {
  return (service as never as Record<string, (...values: unknown[]) => Promise<unknown>>)[methodName](...args);
}
