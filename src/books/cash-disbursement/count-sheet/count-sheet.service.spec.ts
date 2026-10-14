import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  generateTemporaryTransactionNumberForCompanyBranch,
  resolveTransactionNumberForCompanyBranch,
  suggestTemporaryTransactionNumberForCompanyBranch,
  suggestTransactionNumberForCompanyBranch,
} from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { CountSheetService } from './count-sheet.service';
import { CreateCountSheetDto } from './dto/create-count-sheet.dto';
import { CountSheetMapper } from './mappers/count-sheet.mapper';

jest.mock('../../../common/utils/module-access.util', () => ({
  ensureActiveCompanyAccess: jest.fn(),
  getActiveCompanyId: jest.fn(() => 7),
}));
jest.mock('../../../common/utils/module-permissions.util', () => ({
  ensureModuleAction: jest.fn(),
}));
jest.mock('../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper', () => ({
  generateTemporaryTransactionNumberForCompanyBranch: jest.fn(),
  resolveTransactionNumberForCompanyBranch: jest.fn(),
  suggestTemporaryTransactionNumberForCompanyBranch: jest.fn(),
  suggestTransactionNumberForCompanyBranch: jest.fn(),
}));

describe('CountSheetService numbering', () => {
  const user = {} as AuthUser;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(suggestTransactionNumberForCompanyBranch).mockResolvedValue({
      inputMode: 'AUTO',
      transactionNumber: 'CS000001',
    } as Awaited<ReturnType<typeof suggestTransactionNumberForCompanyBranch>>);
    jest.mocked(suggestTemporaryTransactionNumberForCompanyBranch).mockResolvedValue('CSTMP-000001');
    jest.mocked(generateTemporaryTransactionNumberForCompanyBranch).mockResolvedValue('CSTMP-000001');
    jest.mocked(resolveTransactionNumberForCompanyBranch).mockResolvedValue('CS000001');
  });

  it('shows the temporary registry number for Sheet No.', async () => {
    const prisma = { companyUnit: { findFirst: jest.fn().mockResolvedValue({ id: 3 }) } };
    const service = new CountSheetService(prisma as unknown as PrismaService);

    await expect(service.suggestSheetNumber(user)).resolves.toMatchObject({
      branchUnitId: 3,
      inputMode: 'AUTO',
      sheetNo: 'CSTMP-000001',
      temporarySheetNo: 'CSTMP-000001',
    });
  });

  it.each([
    ['Draft', 'CSTMP-000001', 'CSTMP-000001'],
    ['Submitted', 'CS000001', null],
  ])('saves %s with the correct Sheet No.', async (status, sheetNo, temporarySheetNo) => {
    const create = jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...data, id: 1n }));
    const tx = { pettyCashCountSheet: { create } };
    const prisma = {
      companyUnit: { findFirst: jest.fn().mockResolvedValue({ id: 3 }) },
      $transaction: jest.fn((callback) => callback(tx)),
    };
    const mapper = jest.spyOn(CountSheetMapper, 'toResponseDto').mockImplementation((record) => record as never);
    const service = new CountSheetService(prisma as unknown as PrismaService);
    const dto = {
      countDate: '2026-10-08',
      countTime: '02:00 PM',
      sheetNo: 'CSTMP-000001',
      status,
      pettyCashFundName: 'Petty Cash Fund',
      fundCode: 'PCF-001',
      custodianName: 'Custodian',
      countedBy: 'Accounting',
      location: 'Head Office',
      denominations: [],
      checks: [],
      vouchers: [],
    } satisfies CreateCountSheetDto;

    try {
      await service.create(user, dto);
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ branchUnitId: 3, sheetNo, temporarySheetNo }),
        }),
      );
      if (status === 'Submitted') {
        expect(resolveTransactionNumberForCompanyBranch).toHaveBeenCalledWith(
          tx,
          expect.objectContaining({ moduleCode: 'CS', requestedTransactionNumber: null }),
        );
      }
    } finally {
      mapper.mockRestore();
    }
  });

  it('replaces a draft Sheet No. with a final number on submission', async () => {
    const existing = {
      id: 1n,
      branchUnitId: 3,
      sheetNo: 'CSTMP-000001',
      temporarySheetNo: 'CSTMP-000001',
      status: 'Draft',
      totalCashOnHand: 0,
      totalChecksOnHand: 0,
      totalOutstandingPcvs: 0,
      authorizedFundAmount: 0,
    };
    const update = jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...existing, ...data }));
    const tx = { pettyCashCountSheet: { update } };
    const prisma = {
      pettyCashCountSheet: { findFirst: jest.fn().mockResolvedValue(existing) },
      $transaction: jest.fn((callback) => callback(tx)),
    };
    const mapper = jest.spyOn(CountSheetMapper, 'toResponseDto').mockImplementation((record) => record as never);
    const service = new CountSheetService(prisma as unknown as PrismaService);

    try {
      await service.update(user, '1', { status: 'Submitted', sheetNo: 'CSTMP-000001' });
      expect(update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ sheetNo: 'CS000001', temporarySheetNo: null, status: 'Submitted' }),
        }),
      );
      expect(resolveTransactionNumberForCompanyBranch).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({ moduleCode: 'CS', requestedTransactionNumber: null }),
      );
    } finally {
      mapper.mockRestore();
    }
  });
});
