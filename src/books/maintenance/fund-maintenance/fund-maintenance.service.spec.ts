import { BadRequestException } from '@nestjs/common';
import { ChartAccountStatus, FundClassification, FundStatus, PartyStatus, PartyType, ResponsibilityCenterStatus } from '#gr8neo/prisma/books';
import { booksPersistence } from '../../../../test/helpers/books-persistence';
import { AppRole } from '../../../common/enums/app-role.enum';
import { FundMaintenanceService } from './fund-maintenance.service';

const admin = { id: 7, companyId: 11, role: AppRole.SUPER_ADMIN, permissions: [] } as never;

const employee = {
  id: 21n,
  partyCodeNo: 'EMP-1',
  partyName: 'Ana Reyes',
  firstName: null,
  lastName: null,
  status: PartyStatus.ACTIVE,
  partyTypes: [PartyType.EMPLOYEE],
  defaultResponsibilityCenterId: 31n,
};

function fundRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 1n,
    companyId: 11,
    branchUnitId: 5,
    fundCode: 'PCF000001',
    fundName: 'Head Office Petty Cash',
    classification: FundClassification.PETTY_CASH,
    custodianPartyId: 21n,
    responsibilityCenterId: 31n,
    projectId: null,
    currencyCode: 'PHP',
    fundAccountId: 41n,
    remarks: null,
    status: FundStatus.PENDING_FUNDING,
    activatedAt: null,
    createdByUserId: 7,
    createdAt: new Date('2026-11-27T00:00:00Z'),
    updatedByUserId: null,
    updatedAt: new Date('2026-11-27T00:00:00Z'),
    deletedAt: null,
    custodianParty: { id: 21n, partyCodeNo: 'EMP-1', partyName: 'Ana Reyes', firstName: null, lastName: null },
    responsibilityCenter: { id: 31n, code: 'ACCT', name: 'Accounting' },
    project: null,
    fundAccount: { id: 41n, accountCode: '1010', accountTitle: 'Petty Cash Fund' },
    ...overrides,
  };
}

function createService() {
  const prisma: Record<string, any> = {
    fund: { findMany: jest.fn(), findFirst: jest.fn(), count: jest.fn().mockResolvedValue(0), groupBy: jest.fn(), create: jest.fn(), update: jest.fn() },
    party: { findFirst: jest.fn().mockResolvedValue(employee) },
    responsibilityCenter: { findFirst: jest.fn().mockResolvedValue({ status: ResponsibilityCenterStatus.ACTIVE }) },
    projectMaintenance: { findFirst: jest.fn() },
    chartAccount: { findFirst: jest.fn().mockResolvedValue({ status: ChartAccountStatus.ACTIVE, isPostingAccount: true }) },
    companyUnit: { findFirst: jest.fn().mockResolvedValue({ id: 5 }) },
    user: { findMany: jest.fn().mockResolvedValue([]) },
    auditLog: { create: jest.fn() },
  };
  prisma.$transaction = jest.fn((callback: (tx: unknown) => unknown) => callback(prisma));
  const currency = { getBaseCurrencyCode: jest.fn().mockResolvedValue('PHP') };
  const [books, core] = booksPersistence(prisma);
  jest.spyOn(core, 'numberingReferences').mockReturnValue({} as never);
  const service = new FundMaintenanceService(books, core, currency as never);
  return { prisma, service };
}

jest.mock('../../system-administration/transaction-number-sequences/transaction-number-sequence.helper', () => ({
  resolveTransactionNumberForCompanyBranch: jest.fn().mockResolvedValue('PCF000001'),
}));

const createDto = {
  classification: FundClassification.PETTY_CASH,
  fundName: '  Head Office   Petty Cash ',
  custodianPartyId: '21',
  responsibilityCenterId: '31',
  fundAccountId: '41',
};

describe('FundMaintenanceService', () => {
  it('creates a pending-funding fund with an employee custodian', async () => {
    const { prisma, service } = createService();
    prisma.fund.findFirst.mockResolvedValue(null);
    prisma.fund.create.mockResolvedValue(fundRow());

    const result = await service.create(admin, createDto);

    expect(prisma.fund.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          fundCode: 'PCF000001',
          fundName: 'Head Office Petty Cash',
          custodianPartyId: 21n,
          responsibilityCenterId: 31n,
          fundAccountId: 41n,
          currencyCode: 'PHP',
          status: FundStatus.PENDING_FUNDING,
        }),
      }),
    );
    expect(result.fund).toEqual(expect.objectContaining({ fundCode: 'PCF000001', custodian: { id: '21', code: 'EMP-1', name: 'Ana Reyes' } }));
  });

  it.each([
    ['a non-employee party', { ...employee, partyTypes: [PartyType.VENDOR] }, 'The Custodian must be an Employee party.'],
    ['an inactive employee', { ...employee, status: PartyStatus.INACTIVE }, 'The Custodian is inactive.'],
    ['a party of another company', null, 'Select a Custodian from this company.'],
  ])('rejects %s as custodian', async (_label, party, message) => {
    const { prisma, service } = createService();
    prisma.party.findFirst.mockResolvedValue(party);

    await expect(service.create(admin, createDto)).rejects.toThrow(new BadRequestException(message));
    expect(prisma.party.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 21n, companyId: 11, deletedAt: null } }));
    expect(prisma.fund.create).not.toHaveBeenCalled();
  });

  it('rejects an inactive responsibility center and a non-posting fund account', async () => {
    const inactiveCenter = createService();
    inactiveCenter.prisma.responsibilityCenter.findFirst.mockResolvedValue({ status: ResponsibilityCenterStatus.INACTIVE });
    await expect(inactiveCenter.service.create(admin, createDto)).rejects.toThrow('The Responsibility Center is inactive.');

    const headerAccount = createService();
    headerAccount.prisma.chartAccount.findFirst.mockResolvedValue({ status: ChartAccountStatus.ACTIVE, isPostingAccount: false });
    await expect(headerAccount.service.create(admin, createDto)).rejects.toThrow('The Fund Account must be a posting account.');
  });

  it('lets one employee hold several funds', async () => {
    const { prisma, service } = createService();
    prisma.fund.findFirst.mockResolvedValue(null);
    prisma.fund.create.mockResolvedValue(fundRow({ id: 2n, fundName: 'IT Petty Cash' }));

    await expect(service.create(admin, { ...createDto, fundName: 'IT Petty Cash' })).resolves.toBeDefined();
    // The only uniqueness check is on the fund name, never on the custodian.
    expect(prisma.fund.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.not.objectContaining({ custodianPartyId: expect.anything() }) }),
    );
  });

  it('changes the custodian of a pending-funding fund', async () => {
    const { prisma, service } = createService();
    prisma.fund.findFirst.mockResolvedValueOnce(fundRow());
    prisma.party.findFirst.mockResolvedValue({ ...employee, id: 22n, partyCodeNo: 'EMP-2' });
    prisma.fund.update.mockResolvedValue(fundRow({ custodianPartyId: 22n }));

    await service.update(admin, '1', { custodianPartyId: '22' });

    expect(prisma.fund.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ custodianPartyId: 22n }) }));
  });

  it.each([
    ['custodian', { custodianPartyId: '22' }, 'The Custodian of a active fund cannot be changed directly.'],
    ['responsibility center', { responsibilityCenterId: '32' }, 'The Responsibility Center of a active fund cannot be changed directly.'],
    ['currency', { currencyCode: 'USD' }, 'The Currency of a active fund cannot be changed directly.'],
  ])('locks the %s once the fund is active', async (_label, dto, message) => {
    const { prisma, service } = createService();
    prisma.fund.findFirst.mockResolvedValueOnce(fundRow({ status: FundStatus.ACTIVE }));

    await expect(service.update(admin, '1', dto)).rejects.toThrow(new BadRequestException(message));
    expect(prisma.fund.update).not.toHaveBeenCalled();
  });

  it('still lets an active fund rename itself', async () => {
    const { prisma, service } = createService();
    prisma.fund.findFirst.mockResolvedValueOnce(fundRow({ status: FundStatus.ACTIVE })).mockResolvedValueOnce(null);
    prisma.fund.update.mockResolvedValue(fundRow({ status: FundStatus.ACTIVE, fundName: 'Main Petty Cash' }));

    await service.update(admin, '1', { fundName: 'Main Petty Cash', custodianPartyId: '21' });

    expect(prisma.fund.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ fundName: 'Main Petty Cash' }) }));
  });

  it('suspends an active fund and reactivates a suspended one only', async () => {
    const { prisma, service } = createService();
    prisma.fund.findFirst.mockResolvedValueOnce(fundRow({ status: FundStatus.ACTIVE }));
    prisma.fund.update.mockResolvedValue(fundRow({ status: FundStatus.SUSPENDED }));
    await expect(service.updateStatus(admin, '1', { status: FundStatus.SUSPENDED })).resolves.toEqual(
      expect.objectContaining({ message: 'Fund suspended successfully.' }),
    );

    prisma.fund.findFirst.mockResolvedValueOnce(fundRow({ status: FundStatus.PENDING_FUNDING }));
    await expect(service.updateStatus(admin, '1', { status: FundStatus.ACTIVE })).rejects.toThrow('A pending funding fund cannot be set to active.');
  });
});
