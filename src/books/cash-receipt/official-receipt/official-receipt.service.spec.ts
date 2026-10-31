import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { OfficialReceiptStatus, PaymentTypeStatus } from '#gr8neo/prisma/books';
import type { PaymentType, Prisma } from '#gr8neo/prisma/books';
import type { BooksPrismaService } from '../../../prisma/books-prisma.service';
import type { CoreLookupService } from '../../../core/access/core-lookup.service';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import type { JournalVoucherCopySourceService } from '../../general-journal/journal-voucher/copy-from/journal-voucher-copy-source.service';
import { OfficialReceiptService } from './official-receipt.service';
import type { OfficialReceiptAccountingService } from './services/official-receipt-accounting.service';
import type { CashAdvanceSettlementService } from '../../cash-disbursement/cash-advance/cash-advance-settlement.service';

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
    {} as CashAdvanceSettlementService,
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
    {} as CashAdvanceSettlementService,
  );
  const user = { companyId: 12, role: 'USER', permissions: ['OTHER:create', 'OTHER:update'] } as unknown as AuthUser;

  it('denies create, update, and approval submission without module permissions', async () => {
    await expect(service.create(user, {} as never)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.update(user, '1', {})).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.updateStatus(user, '1', { status: 'FOR_APPROVAL' })).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('OfficialReceiptService approval journal sync', () => {
  it.each([
    ['FOR_APPROVAL', 'For Approval'],
    ['POSTED', 'Posted'],
  ] as const)('moves the journal to %s with the receipt', async (target, journalStatus) => {
    const current = {
      id: 8n,
      status: target === 'POSTED' ? OfficialReceiptStatus.FOR_APPROVAL : OfficialReceiptStatus.DRAFT,
      temporaryId: null,
      transactionNo: 'OR-8',
      partyCodeSnapshot: 'EMP-8',
      currencyCode: 'PHP',
      exchangeRate: 1,
      grossAmount: 500,
      details: [],
      journalEntries: [],
    };
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const tx = {
      officialReceipt: { update: jest.fn().mockResolvedValue({ ...current, status: target }) },
      journalEntryHeader: { updateMany },
    };
    const service = new OfficialReceiptService(
      { persistence: { $transaction: (callback: (client: typeof tx) => Promise<unknown>) => callback(tx) } } as unknown as BooksPrismaService,
      dummyCore,
      { validatePersistedPayload: jest.fn() } as unknown as OfficialReceiptAccountingService,
      {} as JournalVoucherCopySourceService,
      {} as CashAdvanceSettlementService,
    );
    jest.spyOn(service as never, 'findReceiptOrThrow').mockResolvedValue(current as never);
    jest.spyOn(service as never, 'attachJournalEntries').mockResolvedValue([current] as never);
    jest.spyOn(service as never, 'mapReceiptsWithAuditUsers').mockResolvedValue([current] as never);

    await service.updateStatus({ companyId: 12, permissions: ['OR:update'] } as AuthUser, '8', { status: target });
    expect(updateMany).toHaveBeenCalledWith({
      where: { companyId: 12, referenceId: 8n, referenceType: 'OR' },
      data: { status: journalStatus },
    });
  });
});
