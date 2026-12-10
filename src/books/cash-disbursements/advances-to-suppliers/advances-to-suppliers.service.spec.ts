import { BadRequestException } from '@nestjs/common';
import { AdvancesToSuppliers, Prisma } from '#gr8neo/prisma/books';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { AdvancesToSuppliersService } from './advances-to-suppliers.service';

type AdvancesToSuppliersServiceInternals = {
  isSubmittedStatus: (status: AdvancesToSuppliers) => boolean;
  resolveApprovalAwareSubmissionStatus: (companyId: number, requestedStatus: AdvancesToSuppliers, amount?: number) => Promise<AdvancesToSuppliers>;
  assertAdvanceToSupplierReady: (record: {
    partyCodeSnapshot: string | null;
    partyNameSnapshot: string | null;
    accountCodeSnapshot: string | null;
    totalPoAmount: Prisma.Decimal;
    amount: Prisma.Decimal;
  }) => void;
};

describe('AdvancesToSuppliersService', () => {
  const dummyCore = {
    assertCompanyAccess: jest.fn().mockResolvedValue(undefined),
    auditUserNames: jest.fn().mockResolvedValue(new Map()),
    numberingReferences: jest.fn().mockReturnValue({}),
  } as unknown as CoreLookupService;

  const service = new AdvancesToSuppliersService({ persistence: {} } as BooksPrismaService, dummyCore) as unknown as AdvancesToSuppliersServiceInternals;

  it('treats only submitted statuses as requiring complete data', () => {
    expect(service.isSubmittedStatus(AdvancesToSuppliers.FOR_APPROVAL)).toBe(true);
    expect(service.isSubmittedStatus(AdvancesToSuppliers.POSTED)).toBe(true);
    expect(service.isSubmittedStatus(AdvancesToSuppliers.DRAFT)).toBe(false);
    expect(service.isSubmittedStatus(AdvancesToSuppliers.CANCELLED)).toBe(false);
  });

  it('requires supplier, account, and positive amounts before submission', () => {
    expect(() =>
      service.assertAdvanceToSupplierReady({
        partyCodeSnapshot: 'SUP-001',
        partyNameSnapshot: 'Supplier',
        accountCodeSnapshot: '1200',
        totalPoAmount: new Prisma.Decimal('1000'),
        amount: new Prisma.Decimal('250'),
      }),
    ).not.toThrow();

    expect(() =>
      service.assertAdvanceToSupplierReady({
        partyCodeSnapshot: '',
        partyNameSnapshot: 'Supplier',
        accountCodeSnapshot: '1200',
        totalPoAmount: new Prisma.Decimal('1000'),
        amount: new Prisma.Decimal('250'),
      }),
    ).toThrow(BadRequestException);
  });

  it('keeps FOR_APPROVAL status only when an active approval workflow exists', async () => {
    const prismaWithWorkflow = {
      approvalRule: {
        findMany: jest.fn().mockResolvedValue([
          {
            ruleType: 'default',
            routeName: 'Default',
            amount: '',
            amountRule: 'greaterThan',
            approverSetup: { type: 'Approver-based', approvers: [{ userId: 1, sequence: 1 }] },
          },
        ]),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      approverSetup: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const serviceWithWorkflow = new AdvancesToSuppliersService(
      { persistence: prismaWithWorkflow } as unknown as BooksPrismaService,
      dummyCore,
    ) as unknown as AdvancesToSuppliersServiceInternals;

    const prismaWithoutWorkflow = {
      approvalRule: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null) },
      approverSetup: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const serviceWithoutWorkflow = new AdvancesToSuppliersService(
      { persistence: prismaWithoutWorkflow } as unknown as BooksPrismaService,
      dummyCore,
    ) as unknown as AdvancesToSuppliersServiceInternals;

    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, AdvancesToSuppliers.FOR_APPROVAL, 100)).resolves.toBe(
      AdvancesToSuppliers.FOR_APPROVAL,
    );
    await expect(serviceWithoutWorkflow.resolveApprovalAwareSubmissionStatus(7, AdvancesToSuppliers.FOR_APPROVAL, 100)).resolves.toBe(
      AdvancesToSuppliers.POSTED,
    );
    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, AdvancesToSuppliers.DRAFT, 100)).resolves.toBe(AdvancesToSuppliers.DRAFT);
  });

  it('updates the first supplier-advance detail together with its header', async () => {
    const existing = {
      id: 11n,
      companyId: 1,
      branchUnitId: 2,
      partyId: 4n,
      partyCodeSnapshot: 'SUP-001',
      partyNameSnapshot: 'Supplier',
      accountCodeSnapshot: '1200',
      accountTitleSnapshot: 'Advances to Suppliers',
      transactionNo: 'ATS-000001',
      documentDate: new Date('2026-09-26T00:00:00.000Z'),
      createdAt: new Date('2026-09-26T00:00:00.000Z'),
      updatedAt: new Date('2026-09-26T00:00:00.000Z'),
      exchangeRate: new Prisma.Decimal('1'),
      currencyCode: 'PHP',
      poReference: '',
      totalPoAmount: new Prisma.Decimal('1000'),
      advancePaymentType: 'PERCENTAGE',
      advancePaymentPercentage: new Prisma.Decimal('25'),
      amount: new Prisma.Decimal('250'),
      remarks: null,
      status: AdvancesToSuppliers.DRAFT,
      createdByUserId: null,
      updatedByUserId: null,
    };
    const update = jest.fn().mockResolvedValue(existing);
    const prisma = {
      advancesToSupplier: { findFirst: jest.fn().mockResolvedValue(existing) },
      $transaction: jest.fn((callback) =>
        callback({
          advancesToSupplier: { update },
          auditLog: { create: jest.fn().mockResolvedValue({}) },
        }),
      ),
    };
    const writeService = new AdvancesToSuppliersService({ persistence: prisma } as unknown as BooksPrismaService, dummyCore);
    await writeService.update({ companyId: 1, id: 7 } as AuthUser, '11', { advancePaymentAmount: '300.00' });

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          amount: new Prisma.Decimal('300.00'),
        }),
      }),
    );
  });

  describe('cancel while a voucher uses the advance', () => {
    const setup = (cashUsage: unknown, status: AdvancesToSuppliers = AdvancesToSuppliers.FOR_APPROVAL) => {
      const advance = {
        id: 11n,
        companyId: 1,
        branchUnitId: 2,
        transactionNo: 'ATS-000001',
        amount: new Prisma.Decimal('250'),
        status,
        postedAt: null,
      };
      const calls: string[] = [];
      const update = jest.fn(() => {
        calls.push('lock');
        return Promise.resolve(advance);
      });
      const cashFindFirst = jest.fn(() => {
        calls.push('usage');
        return Promise.resolve(cashUsage);
      });
      const tx = {
        advancesToSupplier: { update },
        cashVoucherDetail: { findFirst: cashFindFirst },
        disbursementVoucherDetail: { findFirst: jest.fn().mockResolvedValue(null) },
        auditLog: { create: jest.fn().mockResolvedValue({}) },
      };
      const prisma = {
        advancesToSupplier: { findFirst: jest.fn().mockResolvedValue(advance) },
        cashVoucherDetail: { findFirst: jest.fn() },
        $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
      };
      const writeService = new AdvancesToSuppliersService({ persistence: prisma } as unknown as BooksPrismaService, dummyCore);
      return { writeService, prisma, update, cashFindFirst, calls };
    };

    it('locks the advance and checks usage inside the transaction, counting Closed vouchers', async () => {
      const { writeService, prisma, update, cashFindFirst, calls } = setup({ id: 1n, voucher: { transactionNo: 'CV-000009' } });

      await expect(
        writeService.updateStatus({ companyId: 1, id: 7, permissions: ['ATS:cancel'] } as unknown as AuthUser, '11', { status: AdvancesToSuppliers.CANCELLED }),
      ).rejects.toThrow('Cannot cancel: this transaction is used by CV-000009.');

      // The row lock comes first, so a CV/DV saving in parallel has committed (or not started) before usage is read.
      expect(calls).toEqual(['lock', 'usage']);
      expect(update).toHaveBeenCalledTimes(1);
      expect(update).toHaveBeenCalledWith({ where: { id: 11n }, data: { updatedAt: expect.any(Date) } });
      expect(prisma.cashVoucherDetail.findFirst).not.toHaveBeenCalled();
      expect(cashFindFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ voucher: expect.objectContaining({ status: { in: expect.arrayContaining(['CLOSED']) } }) }),
        }),
      );
    });

    it('rejects cancellation of a posted advance before checking voucher usage', async () => {
      const { writeService, prisma, cashFindFirst } = setup({ id: 1n, voucher: { transactionNo: 'CV-000009' } }, AdvancesToSuppliers.POSTED);

      await expect(
        writeService.updateStatus({ companyId: 1, id: 7, permissions: ['ATS:cancel'] } as unknown as AuthUser, '11', { status: AdvancesToSuppliers.CANCELLED }),
      ).rejects.toThrow('Cannot cancel: this transaction is already posted.');

      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.cashVoucherDetail.findFirst).not.toHaveBeenCalled();
      expect(cashFindFirst).not.toHaveBeenCalled();
    });
  });
});
