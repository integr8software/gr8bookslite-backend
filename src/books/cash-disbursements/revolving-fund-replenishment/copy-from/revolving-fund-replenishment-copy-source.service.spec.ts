import { BadRequestException } from '@nestjs/common';
import { FundOpeningItemSource, RevolvingFundReplenishmentStatus } from '#gr8neo/prisma/books';
import {
  isRecognizedReplenishmentLine,
  RevolvingFundReplenishmentCopySourceService,
  type ValidateCopiedVoucherDetailsInput,
} from './revolving-fund-replenishment-copy-source.service';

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
  transactionNo: 'RFR-0001',
  status: RevolvingFundReplenishmentStatus.APPROVED,
  branchUnitId: 3,
  partyId: 9n,
  partyCodeSnapshot: 'EMP-001',
  currencyCode: 'PHP',
  amount: 1000,
  details: [
    { grossAmount: 600, netPayableAmount: 580, revolvingFund: null },
    { grossAmount: 400, netPayableAmount: 400, revolvingFund: null },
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
  details: lines({ revolvingFundReplenishmentId: '5', grossAmount: 500, netPayableAmount: 480, accountId: '30' }),
  ...overrides,
});

describe('RevolvingFundReplenishmentCopySourceService.validateCopiedDetails', () => {
  let tx: { revolvingFundReplenishment: { updateMany: jest.Mock; findMany: jest.Mock }; journalEntryHeader: { findMany: jest.Mock } };
  let service: RevolvingFundReplenishmentCopySourceService;

  beforeEach(() => {
    tx = {
      revolvingFundReplenishment: { updateMany: jest.fn(), findMany: jest.fn().mockResolvedValue([replenishment()]) },
      journalEntryHeader: { findMany: jest.fn().mockResolvedValue([]) },
    };
    getVoucherLineConsumption.mockResolvedValue(consumption());
    service = new RevolvingFundReplenishmentCopySourceService({} as never, {} as never);
  });

  const validate = (value = input()) => service.validateCopiedDetails(tx as never, value);

  it('does nothing when no line copies from a replenishment', async () => {
    await validate(input({ details: [{ grossAmount: 100 }] }));
    expect(tx.revolvingFundReplenishment.updateMany).not.toHaveBeenCalled();
  });

  it('locks the copied replenishments, reads them in the company and accepts an allocation within the remaining amount', async () => {
    await expect(validate()).resolves.toBeUndefined();
    expect(tx.revolvingFundReplenishment.updateMany).toHaveBeenCalledWith({ where: { id: { in: [5n] } }, data: { updatedAt: expect.any(Date) } });
    expect(tx.revolvingFundReplenishment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: [5n] }, companyId: 7, deletedAt: null } }),
    );
    expect(getVoucherLineConsumption).toHaveBeenCalledWith(tx, 7, 'revolvingFundReplenishmentId', [5n], 'cash-voucher', undefined);
  });

  it('requires a party', async () => {
    await expect(validate(input({ partyId: null, partyCode: '' }))).rejects.toThrow('Party is required when copying from Revolving Fund Replenishment.');
  });

  it('refuses a replenishment that is missing or in another company', async () => {
    tx.revolvingFundReplenishment.findMany.mockResolvedValue([]);
    await expect(validate()).rejects.toThrow('One or more Revolving Fund Replenishments were not found.');
  });

  it.each([
    ['not approved', { status: RevolvingFundReplenishmentStatus.DRAFT }, 'RFR RFR-0001 is not available for voucher copying.'],
    ['in another branch', { branchUnitId: 4 }, 'RFR RFR-0001 belongs to a different branch.'],
    ['for another party', { partyId: 10n }, 'RFR RFR-0001 belongs to a different party.'],
    ['in another currency', { currencyCode: 'USD' }, 'RFR RFR-0001 uses USD, not php.'],
  ])('refuses a replenishment %s', async (_case, overrides, message) => {
    tx.revolvingFundReplenishment.findMany.mockResolvedValue([replenishment(overrides)]);
    await expect(validate()).rejects.toThrow(new BadRequestException(message));
  });

  it('matches the party by code, ignoring case, when no party id is sent', async () => {
    await expect(validate(input({ partyId: null, partyCode: ' emp-001 ' }))).resolves.toBeUndefined();
    await expect(validate(input({ partyId: null, partyCode: 'EMP-002' }))).rejects.toThrow('RFR RFR-0001 belongs to a different party.');
  });

  it('refuses more than the gross amount other vouchers left', async () => {
    getVoucherLineConsumption.mockResolvedValue(consumption({ '5': 600 }, { '5': 100 }));
    await expect(validate()).rejects.toThrow('RFR RFR-0001 only has 400.00 gross amount remaining.');
  });

  it('refuses more than the disburse amount other vouchers left', async () => {
    getVoucherLineConsumption.mockResolvedValue(consumption({ '5': 0 }, { '5': 600 }));
    await expect(validate()).rejects.toThrow('RFR RFR-0001 only has 380.00 disburse amount remaining.');
  });

  it('falls back to the header amount when the replenishment has no line amounts', async () => {
    tx.revolvingFundReplenishment.findMany.mockResolvedValue([replenishment({ amount: 450, details: [] })]);
    await expect(validate()).rejects.toThrow('RFR RFR-0001 only has 450.00 gross amount remaining.');
  });

  it('requires the payment of an already-booked (opening) replenishment to debit the fund account', async () => {
    tx.revolvingFundReplenishment.findMany.mockResolvedValue([
      replenishment({ details: [{ grossAmount: 1000, netPayableAmount: 1000, revolvingFund: { id: 40n, openingSource: FundOpeningItemSource.EXTERNAL } }] }),
    ]);
    await expect(validate()).rejects.toThrow('RFR RFR-0001 replenishes vouchers that are already booked: its payment must debit the fund account.');
    await expect(
      validate(input({ details: lines({ revolvingFundReplenishmentId: '5', grossAmount: 500, netPayableAmount: 500, accountId: '21' }) })),
    ).resolves.toBeUndefined();
  });
});

describe('isRecognizedReplenishmentLine', () => {
  // A recognized line must not get the source voucher expense type back: the payment would book the expense twice.
  it('is true for a fund-account line with no expense type', () => {
    expect(isRecognizedReplenishmentLine({ disbursementTypeId: null, disbursementAccountId: 304n })).toBe(true);
  });

  it('is false for an expense line or a legacy line with neither id', () => {
    expect(isRecognizedReplenishmentLine({ disbursementTypeId: 7n, disbursementAccountId: 161n })).toBe(false);
    expect(isRecognizedReplenishmentLine({ disbursementTypeId: null, disbursementAccountId: null })).toBe(false);
  });
});
