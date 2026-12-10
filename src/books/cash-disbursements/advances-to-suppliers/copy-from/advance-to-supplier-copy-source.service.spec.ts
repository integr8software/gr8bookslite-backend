import { BadRequestException } from '@nestjs/common';
import { AdvancesToSuppliers } from '#gr8neo/prisma/books';
import { AdvanceToSupplierCopySourceService, type ValidateAdvanceToSupplierCopiedDetailsInput } from './advance-to-supplier-copy-source.service';

jest.mock('../../cash-voucher/utils/voucher-line-consumption.util', () => ({
  ...jest.requireActual('../../cash-voucher/utils/voucher-line-consumption.util'),
  getVoucherLineConsumption: jest.fn(),
}));

const { getVoucherLineConsumption } = jest.requireMock<{ getVoucherLineConsumption: jest.Mock }>('../../cash-voucher/utils/voucher-line-consumption.util');

const consumption = (gross: Record<string, number> = {}, disburse: Record<string, number> = {}) => ({
  gross: new Map(Object.entries(gross)),
  disburse: new Map(Object.entries(disburse)),
});

const advance = (overrides: Record<string, unknown> = {}) => ({
  id: 5n,
  transactionNo: 'ATS-0001',
  status: AdvancesToSuppliers.POSTED,
  branchUnitId: 3,
  partyId: 9n,
  partyCodeSnapshot: 'SUP-001',
  currencyCode: 'PHP',
  amount: 1000,
  ...overrides,
});

const input = (overrides: Partial<ValidateAdvanceToSupplierCopiedDetailsInput> = {}): ValidateAdvanceToSupplierCopiedDetailsInput => ({
  branchUnitId: 3,
  companyId: 7,
  currencyCode: 'php',
  partyCode: 'SUP-001',
  partyId: 9n,
  target: 'disbursement-voucher',
  currentTargetId: 44n,
  details: [{ advancesToSupplierId: '5', grossAmount: 500, netPayableAmount: 480 }],
  ...overrides,
});

describe('AdvanceToSupplierCopySourceService.validateCopiedDetails', () => {
  let tx: { advancesToSupplier: { updateMany: jest.Mock; findMany: jest.Mock } };
  let service: AdvanceToSupplierCopySourceService;

  beforeEach(() => {
    tx = { advancesToSupplier: { updateMany: jest.fn(), findMany: jest.fn().mockResolvedValue([advance()]) } };
    getVoucherLineConsumption.mockResolvedValue(consumption());
    service = new AdvanceToSupplierCopySourceService({} as never, {} as never);
  });

  const validate = (value = input()) => service.validateCopiedDetails(tx as never, value);

  it('does nothing when no line copies from an advance', async () => {
    await validate(input({ details: [{ grossAmount: 100 }] }));
    expect(tx.advancesToSupplier.updateMany).not.toHaveBeenCalled();
    expect(tx.advancesToSupplier.findMany).not.toHaveBeenCalled();
  });

  it('locks each copied advance, reads it in the company and accepts an allocation within the remaining amount', async () => {
    await expect(validate()).resolves.toBeUndefined();
    // Same row lock the advance's own cancel takes, so the two never interleave.
    expect(tx.advancesToSupplier.updateMany).toHaveBeenCalledWith({ where: { id: { in: [5n] } }, data: { updatedAt: expect.any(Date) } });
    expect(tx.advancesToSupplier.findMany).toHaveBeenCalledWith({ where: { id: { in: [5n] }, companyId: 7, deletedAt: null } });
    // The voucher being saved is excluded, so editing it does not count its own lines twice.
    expect(getVoucherLineConsumption).toHaveBeenCalledWith(tx, 7, 'advancesToSupplierId', [5n], 'disbursement-voucher', 44n);
  });

  it('requires a party', async () => {
    await expect(validate(input({ partyId: null, partyCode: '' }))).rejects.toThrow('Party is required when copying from Advances to Suppliers.');
  });

  it('refuses an advance that is missing or in another company', async () => {
    tx.advancesToSupplier.findMany.mockResolvedValue([]);
    await expect(validate()).rejects.toThrow('One or more Advances to Suppliers records were not found.');
  });

  it.each([
    ['not posted', { status: AdvancesToSuppliers.FOR_APPROVAL }, 'ATS ATS-0001 is not available for voucher copying.'],
    ['in another branch', { branchUnitId: 4 }, 'ATS ATS-0001 belongs to a different branch.'],
    ['for another party', { partyId: 10n }, 'ATS ATS-0001 belongs to a different party.'],
    ['in another currency', { currencyCode: 'USD' }, 'ATS ATS-0001 uses USD, not php.'],
  ])('refuses an advance %s', async (_case, overrides, message) => {
    tx.advancesToSupplier.findMany.mockResolvedValue([advance(overrides)]);
    await expect(validate()).rejects.toThrow(new BadRequestException(message));
  });

  it('matches the party by code, ignoring case, when no party id is sent', async () => {
    await expect(validate(input({ partyId: null, partyCode: ' sup-001 ' }))).resolves.toBeUndefined();
    await expect(validate(input({ partyId: null, partyCode: 'SUP-002' }))).rejects.toThrow('ATS ATS-0001 belongs to a different party.');
  });

  it('refuses more than the gross amount other vouchers left', async () => {
    getVoucherLineConsumption.mockResolvedValue(consumption({ '5': 600 }, { '5': 0 }));
    await expect(validate()).rejects.toThrow('ATS ATS-0001 only has 400.00 gross amount remaining.');
  });

  it('refuses more than the disbursement amount other vouchers left', async () => {
    getVoucherLineConsumption.mockResolvedValue(consumption({ '5': 0 }, { '5': 600 }));
    await expect(validate()).rejects.toThrow('ATS ATS-0001 only has 400.00 disbursement amount remaining.');
  });

  it('adds up several lines copied from the same advance before checking the balance', async () => {
    const details = [
      { advancesToSupplierId: '5', grossAmount: 600, netPayableAmount: 600 },
      { advancesToSupplierId: '5', grossAmount: 500, netPayableAmount: 500 },
    ];
    await expect(validate(input({ details }))).rejects.toThrow('ATS ATS-0001 only has 1000.00 gross amount remaining.');
  });
});
