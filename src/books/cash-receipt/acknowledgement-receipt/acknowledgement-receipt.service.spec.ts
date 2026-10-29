import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PaymentTypeStatus } from '#gr8neo/prisma/books';
import type { PaymentType, Prisma } from '#gr8neo/prisma/books';
import type { AcknowledgementReceiptDetailDto } from './dto/acknowledgement-receipt-detail.dto';
import type { BooksPrismaService } from '../../../prisma/books-prisma.service';
import type { CoreLookupService } from '../../../core/access/core-lookup.service';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import type { JournalVoucherCopySourceService } from '../../general-journal/journal-voucher/copy-from/journal-voucher-copy-source.service';
import type { CashAdvanceSettlementService } from '../../cash-disbursement/cash-advance/cash-advance-settlement.service';
import { AcknowledgementReceiptService } from './acknowledgement-receipt.service';
import type { AcknowledgementReceiptAccountingService } from './services/acknowledgement-receipt-accounting.service';

const dummyCore = {
  assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
  auditUserNames: jest.fn().mockResolvedValue(new Map()),
  numberingReferences: jest.fn().mockReturnValue({}),
  findFirstCompanyUnit: jest.fn().mockResolvedValue({ id: 10 }),
} as unknown as CoreLookupService;

describe('AcknowledgementReceiptService payment type resolution', () => {
  const findFirst = jest.fn();
  const prisma = {
    paymentType: { findFirst },
  } as unknown as Prisma.TransactionClient;
  const service = new AcknowledgementReceiptService(
    { persistence: prisma } as unknown as BooksPrismaService,
    dummyCore,
    {} as AcknowledgementReceiptAccountingService,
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

describe('AcknowledgementReceiptService entry persistence', () => {
  const service = new AcknowledgementReceiptService(
    { persistence: {} } as unknown as BooksPrismaService,
    dummyCore,
    {} as AcknowledgementReceiptAccountingService,
    {} as JournalVoucherCopySourceService,
    {} as CashAdvanceSettlementService,
  );

  it('stores each collection item and its hidden columns in AcknowledgementReceiptDetails', async () => {
    const createMany = jest.fn().mockResolvedValue({ count: 1 });
    const tx = {
      acknowledgementReceiptDetails: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }), createMany },
    } as unknown as Prisma.TransactionClient;
    const input: AcknowledgementReceiptDetailDto = {
      lineNumber: 1,
      checkNo: 'CHK-001',
      checkDate: '2026-10-24',
      description: 'Service Revenue',
      partyCode: 'PM-1',
      partyName: 'Customer',
      particulars: 'Collection',
      referenceNo: 'REF-1',
      responsibilityCenter: 'Sales',
      vatType: 'Output VAT (12%)',
      vatPercent: 12,
      cwtCode: 'WC160',
      cwtPercent: 2,
      netAmount: 44000,
      vatAmount: 6000,
      ewtAmount: 1000,
      grossAmount: 50000,
      totalReceived: 49000,
    };

    await service['replaceDetails'](tx, 7n, 1, 2, [{ input, responsibilityCenter: null }]);

    expect(createMany).toHaveBeenCalledWith({
      data: [
        {
          acknowledgementReceiptId: 7n,
          companyId: 1,
          branchUnitId: 2,
          lineNumber: 1,
          checkNo: 'CHK-001',
          checkDate: '2026-10-24',
          description: 'Service Revenue',
          partyCodeSnapshot: 'PM-1',
          partyNameSnapshot: 'Customer',
          particulars: 'Collection',
          referenceNo: 'REF-1',
          responsibilityCenterId: null,
          responsibilityCenterSnapshot: 'Sales',
          vatType: 'Output VAT (12%)',
          vatPercent: 12,
          cwtCode: 'WC160',
          cwtPercent: 2,
          netAmount: 44000,
          vatAmount: 6000,
          ewtAmount: 1000,
          grossAmount: 50000,
          totalReceived: 49000,
        },
      ],
    });
  });

  it('stores accounting rows under JournalEntryHeader with nested JournalEntryDetail rows', async () => {
    const create = jest.fn<Promise<unknown>, [Prisma.JournalEntryHeaderCreateArgs]>().mockResolvedValue({});
    const deleteMany = jest.fn().mockResolvedValue({ count: 0 });
    const tx = {
      $executeRaw: jest.fn().mockResolvedValue(1),
      journalEntryHeader: { create, deleteMany, aggregate: jest.fn().mockResolvedValue({ _max: { jeno: 4n } }) },
    } as unknown as Prisma.TransactionClient;
    const journalEntries = [
      { debit: 500, credit: 0, accountCode: '1010103001', accountTitle: 'Cash in Bank' },
      { debit: 0, credit: 500, accountCode: '4020000001', accountTitle: 'Service Revenue' },
    ].map((entry, index) => ({
      account: null,
      responsibilityCenter: null,
      input: { ...entry, lineNumber: index + 1, currencyCode: 'PHP', exchangeRate: 1, partyCode: 'PM-1', partyName: 'Customer' },
    }));

    await service['replaceJournalEntries'](tx, 7n, 1, 2, 'PHP', 1, journalEntries);

    expect(deleteMany).toHaveBeenCalledWith({ where: { referenceId: 7n, referenceType: 'AR' } });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0]).toMatchObject({
      data: {
        referenceId: 7n,
        referenceType: 'AR',
        companyId: 1,
        branchUnitId: 2,
        jeno: 5n,
        totalDebit: 500,
        totalCredit: 500,
        details: {
          create: [
            { lineNumber: 1, debit: 500, credit: 0, partyCodeSnapshot: 'PM-1' },
            { lineNumber: 2, debit: 0, credit: 500, partyNameSnapshot: 'Customer' },
          ],
        },
      },
    });
  });
});

describe('AcknowledgementReceiptService write permissions', () => {
  const core = { assertCompanyAccess: jest.fn().mockResolvedValue(undefined) } as unknown as CoreLookupService;
  const service = new AcknowledgementReceiptService(
    { persistence: {} } as unknown as BooksPrismaService,
    core,
    {} as AcknowledgementReceiptAccountingService,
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
