import { BadRequestException } from '@nestjs/common';
import { PettyCashVoucherStatus, Prisma } from '@prisma/client';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { PettyCashVoucherService } from './petty-cash-voucher.service';
import { PettyCashVoucherDetailDto } from './dto/petty-cash-voucher-detail.dto';

type PettyCashVoucherServiceInternals = {
  createDetails: (
    tx: Prisma.TransactionClient,
    companyId: number,
    branchUnitId: number | null,
    pcvId: bigint,
    details: PettyCashVoucherDetailDto[],
  ) => Promise<void>;
  isSubmittedStatus: (status: PettyCashVoucherStatus) => boolean;
  assertPettyCashVoucherReady: (record: {
    partyCodeSnapshot: string | null;
    partyNameSnapshot: string | null;
    amount: Prisma.Decimal;
    details?: Array<{
      partyNameSnapshot: string | null;
      grossAmount: Prisma.Decimal;
    }>;
  }) => void;
};

describe('PettyCashVoucherService', () => {
  const service = new PettyCashVoucherService({} as PrismaService, {} as CompanyCurrencyService) as unknown as PettyCashVoucherServiceInternals;

  it('treats only submitted statuses as requiring complete data', () => {
    expect(service.isSubmittedStatus(PettyCashVoucherStatus.FOR_APPROVAL)).toBe(true);
    expect(service.isSubmittedStatus(PettyCashVoucherStatus.SAVED)).toBe(true);
    expect(service.isSubmittedStatus(PettyCashVoucherStatus.DRAFT)).toBe(false);
    expect(service.isSubmittedStatus(PettyCashVoucherStatus.CANCELLED)).toBe(false);
  });

  it('requires party, positive amount, and one valid detail before submission', () => {
    expect(() =>
      service.assertPettyCashVoucherReady({
        partyCodeSnapshot: 'EMP-001',
        partyNameSnapshot: 'Employee',
        amount: new Prisma.Decimal('100'),
        details: [{ partyNameSnapshot: 'Supplier', grossAmount: new Prisma.Decimal('50') }],
      }),
    ).not.toThrow();

    expect(() =>
      service.assertPettyCashVoucherReady({
        partyCodeSnapshot: 'EMP-001',
        partyNameSnapshot: 'Employee',
        amount: new Prisma.Decimal('100'),
        details: [],
      }),
    ).toThrow(BadRequestException);
  });

  it('stores the selected disbursement type ID and separate linked account snapshots', async () => {
    const create = jest.fn();
    const findFirst = jest.fn().mockResolvedValue({
      id: 17n,
      name: 'Staff Meals',
      expenseCoaId: 29n,
      expenseCoa: { accountCode: '5201', accountTitle: 'Employee Welfare Expense' },
    });
    const tx = { defaultAccount: { findFirst }, pettyCashVoucherDetail: { create } } as unknown as Prisma.TransactionClient;

    await service.createDetails(tx, 1, null, 10n, [{ disbursementTypeId: '17', grossAmount: 100, atcAmount: 2 }]);

    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: 17n, companyId: 1, type: 'EXPENSE' }) }));
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        disbursementTypeId: 17n,
        disbursementTypeSnapshot: 'Staff Meals',
        disbursementAccountId: 29n,
        accountCodeSnapshot: '5201',
        accountTitleSnapshot: 'Employee Welfare Expense',
        netPayableAmount: 98,
      }),
    });
  });
});
