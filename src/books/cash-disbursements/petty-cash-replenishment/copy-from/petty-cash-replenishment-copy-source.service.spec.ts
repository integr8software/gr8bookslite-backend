import { BadRequestException } from '@nestjs/common';
import { FundOpeningItemSource, PettyCashReplenishmentStatus } from '#gr8neo/prisma/books';
import { AppRole } from '../../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { PettyCashReplenishmentCopySourceService, type ValidateCopiedVoucherDetailsInput } from './petty-cash-replenishment-copy-source.service';

jest.mock('../../cash-voucher/utils/voucher-line-consumption.util', () => ({
  ...jest.requireActual('../../cash-voucher/utils/voucher-line-consumption.util'),
  getVoucherLineConsumption: jest.fn(),
}));

const { getVoucherLineConsumption } = jest.requireMock<{ getVoucherLineConsumption: jest.Mock }>('../../cash-voucher/utils/voucher-line-consumption.util');

const consumption = (gross: Record<string, number> = {}, disburse: Record<string, number> = {}) => ({
  gross: new Map(Object.entries(gross)),
  disburse: new Map(Object.entries(disburse)),
});

const replenishment = (overrides: Record<string, unknown> = {}) => ({
  id: 5n,
  transactionNo: 'PCR-0001',
  status: PettyCashReplenishmentStatus.APPROVED,
  branchUnitId: 3,
  partyId: 9n,
  partyCodeSnapshot: 'EMP-001',
  currencyCode: 'PHP',
  amount: 1000,
  details: [
    { grossAmount: 600, netPayableAmount: 580, pettyCashVoucher: null },
    { grossAmount: 400, netPayableAmount: 400, pettyCashVoucher: null },
  ],
  fund: { fundAccount: { id: 21n, accountCode: '1010' } },
  ...overrides,
});

/** CV/DV lines also carry their account, which the opening-settlement check reads. */
const lines = (...values: Array<Record<string, unknown>>) => values as NonNullable<ValidateCopiedVoucherDetailsInput['details']>;

const input = (overrides: Partial<ValidateCopiedVoucherDetailsInput> = {}): ValidateCopiedVoucherDetailsInput => ({
  branchUnitId: 3,
  companyId: 7,
  currencyCode: 'php',
  partyCode: 'EMP-001',
  partyId: 9n,
  target: 'cash-voucher',
  details: lines({ pettyCashReplenishmentId: '5', grossAmount: 500, netPayableAmount: 480, accountId: '30' }),
  ...overrides,
});

describe('PettyCashReplenishmentCopySourceService.validateCopiedDetails', () => {
  let tx: { pettyCashReplenishment: { updateMany: jest.Mock; findMany: jest.Mock }; journalEntryHeader: { findMany: jest.Mock } };
  let service: PettyCashReplenishmentCopySourceService;

  beforeEach(() => {
    tx = {
      pettyCashReplenishment: { updateMany: jest.fn(), findMany: jest.fn().mockResolvedValue([replenishment()]) },
      journalEntryHeader: { findMany: jest.fn().mockResolvedValue([]) },
    };
    getVoucherLineConsumption.mockResolvedValue(consumption());
    service = new PettyCashReplenishmentCopySourceService({} as never, {} as never);
  });

  const validate = (value = input()) => service.validateCopiedDetails(tx as never, value);

  it('does nothing when no line copies from a replenishment', async () => {
    await validate(input({ details: [{ grossAmount: 100 }] }));
    expect(tx.pettyCashReplenishment.updateMany).not.toHaveBeenCalled();
  });

  it('locks the copied replenishments, reads them in the company and accepts an allocation within the remaining amount', async () => {
    await expect(validate()).resolves.toBeUndefined();
    expect(tx.pettyCashReplenishment.updateMany).toHaveBeenCalledWith({ where: { id: { in: [5n] } }, data: { updatedAt: expect.any(Date) } });
    expect(tx.pettyCashReplenishment.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: [5n] }, companyId: 7, deletedAt: null } }));
    expect(getVoucherLineConsumption).toHaveBeenCalledWith(tx, 7, 'pettyCashReplenishmentId', [5n], 'cash-voucher', undefined);
  });

  it('requires a party', async () => {
    await expect(validate(input({ partyId: null, partyCode: '' }))).rejects.toThrow('Party is required when copying from Petty Cash Replenishment.');
  });

  it('refuses a replenishment that is missing or in another company', async () => {
    tx.pettyCashReplenishment.findMany.mockResolvedValue([]);
    await expect(validate()).rejects.toThrow('One or more Petty Cash Replenishments were not found.');
  });

  it.each([
    ['not approved', { status: PettyCashReplenishmentStatus.DRAFT }, 'PCR PCR-0001 is not available for voucher copying.'],
    ['in another branch', { branchUnitId: 4 }, 'PCR PCR-0001 belongs to a different branch.'],
    ['for another party', { partyId: 10n }, 'PCR PCR-0001 belongs to a different party.'],
    ['in another currency', { currencyCode: 'USD' }, 'PCR PCR-0001 uses USD, not php.'],
  ])('refuses a replenishment %s', async (_case, overrides, message) => {
    tx.pettyCashReplenishment.findMany.mockResolvedValue([replenishment(overrides)]);
    await expect(validate()).rejects.toThrow(new BadRequestException(message));
  });

  it('matches the party by code, ignoring case, when no party id is sent', async () => {
    await expect(validate(input({ partyId: null, partyCode: ' emp-001 ' }))).resolves.toBeUndefined();
    await expect(validate(input({ partyId: null, partyCode: 'EMP-002' }))).rejects.toThrow('PCR PCR-0001 belongs to a different party.');
  });

  it('refuses more than the gross amount other vouchers left', async () => {
    getVoucherLineConsumption.mockResolvedValue(consumption({ '5': 600 }, { '5': 100 }));
    await expect(validate()).rejects.toThrow('PCR PCR-0001 only has 400.00 gross amount remaining.');
  });

  it('refuses more than the disburse amount other vouchers left', async () => {
    getVoucherLineConsumption.mockResolvedValue(consumption({ '5': 0 }, { '5': 600 }));
    await expect(validate()).rejects.toThrow('PCR PCR-0001 only has 380.00 disburse amount remaining.');
  });

  it('falls back to the header amount when the replenishment has no line amounts', async () => {
    tx.pettyCashReplenishment.findMany.mockResolvedValue([replenishment({ amount: 450, details: [] })]);
    await expect(validate()).rejects.toThrow('PCR PCR-0001 only has 450.00 gross amount remaining.');
  });

  it('requires the payment of an already-booked (opening) replenishment to debit the fund account', async () => {
    tx.pettyCashReplenishment.findMany.mockResolvedValue([
      replenishment({ details: [{ grossAmount: 1000, netPayableAmount: 1000, pettyCashVoucher: { id: 40n, openingSource: FundOpeningItemSource.EXTERNAL } }] }),
    ]);
    await expect(validate()).rejects.toThrow('PCR PCR-0001 replenishes vouchers that are already booked: its payment must debit the fund account.');
    await expect(
      validate(input({ details: lines({ pettyCashReplenishmentId: '5', grossAmount: 500, netPayableAmount: 500, accountId: '21' }) })),
    ).resolves.toBeUndefined();
  });
});

describe('PettyCashReplenishmentCopySourceService.findCandidates', () => {
  it('carries the fund account so a PCR without lines copies to it instead of a fixed code', async () => {
    const record = {
      ...replenishment({ details: [], amount: 750 }),
      documentDate: new Date('2026-12-11'),
      exchangeRate: 1,
      fund: { fundAccount: { id: 21n, accountCode: 'A1112', accountTitle: 'Petty Cash Fund' } },
      partyNameSnapshot: 'Juan',
      project: null,
      projectId: null,
      projectCodeSnapshot: null,
      projectNameSnapshot: null,
      remarks: null,
    };
    const prisma = { pettyCashReplenishment: { findMany: jest.fn().mockResolvedValue([record]), count: jest.fn().mockResolvedValue(1) } };
    const core = { assertCompanyAccess: jest.fn().mockResolvedValue(undefined) };
    getVoucherLineConsumption.mockResolvedValue(consumption());
    const service = new PettyCashReplenishmentCopySourceService({ persistence: prisma } as never, core as never);
    const user = { companyId: 7, id: 1, role: AppRole.SUPER_ADMIN, permissions: [] } as unknown as AuthUser;

    const result = await service.findCandidates(user, { target: 'cash-voucher' } as never);

    expect(result.records[0]).toEqual(
      expect.objectContaining({ availableAmount: 750, fundAccountId: '21', fundAccountCode: 'A1112', fundAccountTitle: 'Petty Cash Fund' }),
    );
  });
});
