import { BadRequestException } from '@nestjs/common';
import { AdvanceToSupplierStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AdvancesToSuppliersService } from './advances-to-suppliers.service';

type AdvancesToSuppliersServiceInternals = {
  isSubmittedStatus: (status: AdvanceToSupplierStatus) => boolean;
  resolveApprovalAwareSubmissionStatus: (companyId: number, requestedStatus: AdvanceToSupplierStatus) => Promise<AdvanceToSupplierStatus>;
  assertAdvanceToSupplierReady: (record: {
    partyCodeSnapshot: string | null;
    partyNameSnapshot: string | null;
    accountCodeSnapshot: string | null;
    totalPoAmount: Prisma.Decimal;
    amount: Prisma.Decimal;
  }) => void;
};

describe('AdvancesToSuppliersService', () => {
  const service = new AdvancesToSuppliersService({} as PrismaService) as unknown as AdvancesToSuppliersServiceInternals;

  it('treats only submitted statuses as requiring complete data', () => {
    expect(service.isSubmittedStatus(AdvanceToSupplierStatus.FOR_APPROVAL)).toBe(true);
    expect(service.isSubmittedStatus(AdvanceToSupplierStatus.POSTED)).toBe(true);
    expect(service.isSubmittedStatus(AdvanceToSupplierStatus.DRAFT)).toBe(false);
    expect(service.isSubmittedStatus(AdvanceToSupplierStatus.CANCELLED)).toBe(false);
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
        findFirst: jest.fn().mockResolvedValue({ id: 'rule-ats-1' }),
      },
    } as unknown as PrismaService;
    const serviceWithWorkflow = new AdvancesToSuppliersService(prismaWithWorkflow) as unknown as AdvancesToSuppliersServiceInternals;

    const prismaWithoutWorkflow = {
      approvalRule: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    } as unknown as PrismaService;
    const serviceWithoutWorkflow = new AdvancesToSuppliersService(prismaWithoutWorkflow) as unknown as AdvancesToSuppliersServiceInternals;

    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, AdvanceToSupplierStatus.FOR_APPROVAL)).resolves.toBe(
      AdvanceToSupplierStatus.FOR_APPROVAL,
    );
    await expect(serviceWithoutWorkflow.resolveApprovalAwareSubmissionStatus(7, AdvanceToSupplierStatus.FOR_APPROVAL)).resolves.toBe(
      AdvanceToSupplierStatus.POSTED,
    );
    await expect(serviceWithWorkflow.resolveApprovalAwareSubmissionStatus(7, AdvanceToSupplierStatus.DRAFT)).resolves.toBe(
      AdvanceToSupplierStatus.DRAFT,
    );
  });
});
