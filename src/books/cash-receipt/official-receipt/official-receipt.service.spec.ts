import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PaymentTypeStatus } from '#gr8neo/prisma/books';
import type { PaymentType, Prisma } from '#gr8neo/prisma/books';
import type { BooksPrismaService } from '../../../prisma/books-prisma.service';
import type { CoreLookupService } from '../../../core/access/core-lookup.service';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import type { JournalVoucherCopySourceService } from '../../general-journal/journal-voucher/copy-from/journal-voucher-copy-source.service';
import { OfficialReceiptService } from './official-receipt.service';
import type { OfficialReceiptAccountingService } from './services/official-receipt-accounting.service';

const dummyCore = {
  assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
  auditUserNames: jest.fn().mockResolvedValue(new Map()),
  numberingReferences: jest.fn().mockReturnValue({}),
  findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 10 }),
} as unknown as CoreLookupService;

describe('OfficialReceiptService payment type resolution', () => {
  const findFirst = jest.fn();
  const prisma = {
    paymentType: { findFirst },
  } as unknown as Prisma.TransactionClient;
  const service = new OfficialReceiptService(
    { persistence: prisma } as unknown as BooksPrismaService,
    dummyCore,
    {} as OfficialReceiptAccountingService,
    {} as JournalVoucherCopySourceService,
  );

  beforeEach(() => {
    findFirst.mockReset();
  });

  it('accepts an active payment type belonging to the receipt company', async () => {
    const paymentType = {
      companyId: 12,
      id: 31n,
      status: PaymentTypeStatus.ACTIVE,
    } as PaymentType;
    findFirst.mockResolvedValue(paymentType);

    await expect(service['resolvePaymentType'](prisma, 12, '31')).resolves.toBe(paymentType);
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        companyId: 12,
        deletedAt: null,
        id: 31n,
        status: PaymentTypeStatus.ACTIVE,
      },
    });
  });

  it('keeps payment type optional when no payment ID is supplied', async () => {
    await expect(service['resolvePaymentType'](prisma, 12, null)).resolves.toBeNull();
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('rejects a payment ID that does not reference an active company payment type', async () => {
    findFirst.mockResolvedValue(null);

    await expect(service['resolvePaymentType'](prisma, 12, '31')).rejects.toThrow(
      new BadRequestException('Payment type must reference an active company payment type.'),
    );
  });
});

describe('OfficialReceiptService write permissions', () => {
  const core = { assertCompanyAccess: jest.fn().mockResolvedValue(undefined) } as unknown as CoreLookupService;
  const service = new OfficialReceiptService(
    { persistence: {} } as unknown as BooksPrismaService,
    core,
    {} as OfficialReceiptAccountingService,
    {} as JournalVoucherCopySourceService,
  );
  const user = { companyId: 12, role: 'USER', permissions: ['OTHER:create', 'OTHER:update'] } as unknown as AuthUser;

  it('denies create, update, and approval submission without module permissions', async () => {
    await expect(service.create(user, {} as never)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.update(user, '1', {})).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.updateStatus(user, '1', { status: 'FOR_APPROVAL' })).rejects.toBeInstanceOf(ForbiddenException);
  });
});
