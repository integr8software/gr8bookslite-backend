import { HttpException, HttpStatus, NotFoundException } from '@nestjs/common';
import { AccessScopeLevel, BillingMode, BillingPaymentPurpose, CompanyUnitType, MembershipRole, MembershipStatus } from '#gr8neo/prisma/core';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { WorkspaceCompaniesService } from './workspace-companies.service';
import { BooksCompanyProvisioningService } from '../../../books/company-provisioning/books-company-provisioning.service';

describe('WorkspaceCompaniesService', () => {
  function createService(
    prismaOverrides: {
      company?: Record<string, unknown>;
      companyUnit?: Record<string, unknown>;
      membership?: Record<string, unknown>;
      masterDefaultRole?: Record<string, unknown>;
      billingPaymentAttempt?: Record<string, unknown>;
    } = {},
  ) {
    const company = { findUnique: jest.fn() };
    const companyUnit = {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
    };
    const membership = { findUnique: jest.fn() };
    const masterDefaultRole = {
      findMany: jest.fn().mockResolvedValue([]),
    };
    const billingPaymentAttempt = { findUnique: jest.fn().mockResolvedValue(null) };

    Object.assign(company, prismaOverrides.company);
    Object.assign(companyUnit, prismaOverrides.companyUnit);
    Object.assign(membership, prismaOverrides.membership);
    if (prismaOverrides.masterDefaultRole) {
      Object.assign(masterDefaultRole, prismaOverrides.masterDefaultRole);
    }
    if (prismaOverrides.billingPaymentAttempt) {
      Object.assign(billingPaymentAttempt, prismaOverrides.billingPaymentAttempt);
    }

    const prisma = { company, companyUnit, membership, masterDefaultRole, billingPaymentAttempt, $transaction: jest.fn() };
    prisma.$transaction.mockImplementation(async (callback: (client: typeof prisma) => Promise<unknown>) => callback(prisma));
    const billingService = {
      requireAddOnPayment: jest.fn().mockResolvedValue(null),
      claimAddOnPaymentAttempt: jest.fn().mockResolvedValue(undefined),
      recordFreeAddOn: jest.fn().mockResolvedValue(undefined),
      notifyAddOnPurchased: jest.fn().mockResolvedValue(undefined),
    };
    const logoStorageService = {
      uploadTemporaryLogo: jest.fn(),
      moveLogo: jest.fn(),
      uploadLogo: jest.fn(),
    };
    const auditLogsService = { record: jest.fn().mockResolvedValue(undefined) };
    const service = new WorkspaceCompaniesService(
      prisma as never,
      {} as never,
      billingService as never,
      {} as never,
      {} as never,
      logoStorageService as never,
      auditLogsService as never,
      new BooksCompanyProvisioningService(),
    );

    return { auditLogsService, billingService, logoStorageService, prisma, service };
  }

  it('lists only companies the user administers, not ones they were added to as a member', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const { service } = createService({ company: { findMany } });

    await service.findAll({ id: 60, role: AppRole.ADMIN } as AuthUser);

    expect(findMany.mock.calls[0]?.[0]?.where).toEqual({
      memberships: { some: { userId: 60, role: MembershipRole.ADMIN, status: { notIn: [MembershipStatus.REMOVED, MembershipStatus.INVITED] } } },
    });
  });

  it('requires a confirmed additional-company payment before company creation can proceed', async () => {
    const { prisma, service } = createService();
    const verifyPayment = (
      service as unknown as {
        hasConfirmedAdditionalCompanyPayment: (user: AuthUser, dto: { billing: { paymentAttemptId: number; billingMode: BillingMode } }) => Promise<boolean>;
      }
    ).hasConfirmedAdditionalCompanyPayment;

    await expect(
      verifyPayment.call(
        service,
        { id: 7, role: AppRole.ADMIN },
        {
          billing: { paymentAttemptId: 45, billingMode: BillingMode.MANUAL },
        },
      ),
    ).rejects.toThrow('Additional company payment must be confirmed before creating the company.');
    expect(prisma.billingPaymentAttempt.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 45 } }));
  });

  it('applies unit access filters and propagates head-office TIN to satellites', async () => {
    const headOffice = {
      id: 10,
      companyId: 20,
      parentUnitId: null,
      type: CompanyUnitType.HEAD_OFFICE,
      code: 'HEAD-OFFICE',
      name: 'Head Office',
      tin: '123456789',
      address: null,
      contactNumber: null,
      email: null,
      isActive: true,
      inheritsCompanyProfile: true,
      canTransactSales: true,
      canHoldInventory: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const satellite = { ...headOffice, id: 11, type: CompanyUnitType.SATELLITE, parentUnitId: 10, tin: null, name: 'Satellite' };
    const membership = {
      role: MembershipRole.USER,
      status: MembershipStatus.ACTIVE,
      accessScope: AccessScopeLevel.BRANCH,
      unitAccess: [{ unitId: 10 }, { unitId: 11 }],
    };
    const { prisma, service } = createService({
      companyUnit: {
        findMany: jest.fn().mockResolvedValue([headOffice, satellite]),
      },
      membership: {
        findUnique: jest.fn().mockResolvedValue(membership),
      },
    });

    const result = await service.findUnits({ id: 5, role: AppRole.USER } as AuthUser, 20);

    expect(prisma.companyUnit.findMany).toHaveBeenCalledWith({
      where: { companyId: 20, id: { in: [10, 11] } },
      orderBy: [{ type: 'asc' }, { createdAt: 'asc' }],
    });
    expect(result).toEqual([
      expect.objectContaining({ id: 10, type: CompanyUnitType.HEAD_OFFICE, tin: '123456789' }),
      expect.objectContaining({ id: 11, type: CompanyUnitType.SATELLITE, tin: '123456789' }),
    ]);
  });

  it('rejects unit listing for a missing or removed membership', async () => {
    const { service } = createService({
      membership: {
        findUnique: jest.fn().mockResolvedValue({ role: MembershipRole.USER, status: MembershipStatus.REMOVED, unitAccess: [] }),
      },
    });

    await expect(service.findUnits({ id: 5, role: AppRole.USER } as AuthUser, 20)).rejects.toThrow(new NotFoundException('Company not found.'));
  });

  it('generates a suffixed branch code when the requested code is already used', async () => {
    const branch = {
      id: 31,
      companyId: 20,
      parentUnitId: 10,
      type: CompanyUnitType.BRANCH,
      code: 'NORTH-2',
      name: 'North Branch',
      tin: '987654321',
      address: null,
      contactNumber: null,
      email: 'north@example.com',
      isActive: true,
      inheritsCompanyProfile: false,
      canTransactSales: true,
      canHoldInventory: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const findFirst = jest
      .fn()
      .mockResolvedValueOnce({ id: 10, type: CompanyUnitType.HEAD_OFFICE, tin: '123456789' })
      .mockResolvedValueOnce({ id: 30 })
      .mockResolvedValueOnce(null);
    const { auditLogsService, prisma, service } = createService({
      company: {
        findUnique: jest.fn().mockResolvedValue({ id: 20, name: 'Acme', tin: '123456789' }),
      },
      companyUnit: {
        findFirst,
        create: jest.fn().mockResolvedValue(branch),
      },
      membership: {
        findUnique: jest.fn().mockResolvedValue({ role: MembershipRole.ADMIN, status: MembershipStatus.ACTIVE }),
      },
    });

    await service.createUnit({ id: 5, role: AppRole.USER } as AuthUser, 20, {
      type: 'BRANCH',
      name: ' North Branch ',
      code: 'NORTH',
      tin: ' 987654321 ',
      email: 'NORTH@EXAMPLE.COM',
    });

    expect(prisma.companyUnit.create).toHaveBeenCalledWith({
      data: {
        companyId: 20,
        parentUnitId: 10,
        type: CompanyUnitType.BRANCH,
        code: 'NORTH-2',
        name: 'North Branch',
        tin: '987654321',
        address: null,
        contactNumber: null,
        email: 'north@example.com',
        isActive: true,
        inheritsCompanyProfile: false,
        canTransactSales: true,
        canHoldInventory: true,
      },
    });
    expect(auditLogsService.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'CREATE', entityType: 'CompanyUnit', entityId: 31 }));
  });

  it('consumes the paid add-on attempt when creating a branch that is charged', async () => {
    const created = { id: 31, companyId: 20, parentUnitId: 10, type: CompanyUnitType.BRANCH, code: 'NORTH', name: 'North', tin: '987-654-321-00000' };
    const { billingService, prisma, service } = createService({
      company: { findUnique: jest.fn().mockResolvedValue({ id: 20, name: 'Acme', tin: '123456789' }) },
      companyUnit: {
        findFirst: jest.fn().mockResolvedValueOnce({ id: 10, type: CompanyUnitType.HEAD_OFFICE, tin: '123456789' }).mockResolvedValueOnce(null),
        create: jest.fn().mockResolvedValue(created),
      },
      membership: { findUnique: jest.fn().mockResolvedValue({ role: MembershipRole.ADMIN, status: MembershipStatus.ACTIVE }) },
    });
    billingService.requireAddOnPayment.mockResolvedValue(88);

    await service.createUnit({ id: 5, role: AppRole.USER } as AuthUser, 20, { type: 'BRANCH', name: 'North', tin: '987-654-321-00000', paymentAttemptId: 88 });

    expect(billingService.requireAddOnPayment).toHaveBeenCalledWith(expect.anything(), {
      companyId: 20,
      purpose: BillingPaymentPurpose.ADDITIONAL_BRANCH,
      paymentAttemptId: 88,
    });
    expect(billingService.claimAddOnPaymentAttempt).toHaveBeenCalledWith(prisma, 88);
    expect(billingService.notifyAddOnPurchased).toHaveBeenCalledWith(5, [88]);
    expect(billingService.recordFreeAddOn).not.toHaveBeenCalled();
  });

  it('records a free add-on when creating a branch costs nothing', async () => {
    const created = { id: 31, companyId: 20, parentUnitId: 10, type: CompanyUnitType.BRANCH, code: 'NORTH', name: 'North', tin: '987-654-321-00000' };
    const { billingService, prisma, service } = createService({
      company: { findUnique: jest.fn().mockResolvedValue({ id: 20, name: 'Acme', tin: '123456789' }) },
      companyUnit: {
        findFirst: jest.fn().mockResolvedValueOnce({ id: 10, type: CompanyUnitType.HEAD_OFFICE, tin: '123456789' }).mockResolvedValueOnce(null),
        create: jest.fn().mockResolvedValue(created),
      },
      membership: { findUnique: jest.fn().mockResolvedValue({ role: MembershipRole.ADMIN, status: MembershipStatus.ACTIVE }) },
    });

    await service.createUnit({ id: 5, role: AppRole.USER } as AuthUser, 20, { type: 'BRANCH', name: 'North', tin: '987-654-321-00000' });

    expect(billingService.recordFreeAddOn).toHaveBeenCalledWith(prisma, {
      companyId: 20,
      ownerUserId: 5,
      purpose: BillingPaymentPurpose.ADDITIONAL_BRANCH,
      itemName: 'North',
    });
  });

  it('does not create the branch when a payment is required but missing', async () => {
    const { billingService, prisma, service } = createService({
      company: { findUnique: jest.fn().mockResolvedValue({ id: 20, name: 'Acme', tin: '123456789' }) },
      companyUnit: { findFirst: jest.fn().mockResolvedValueOnce({ id: 10, type: CompanyUnitType.HEAD_OFFICE, tin: '123456789' }).mockResolvedValueOnce(null) },
      membership: { findUnique: jest.fn().mockResolvedValue({ role: MembershipRole.ADMIN, status: MembershipStatus.ACTIVE }) },
    });
    billingService.requireAddOnPayment.mockRejectedValue(new HttpException('Payment required', HttpStatus.PAYMENT_REQUIRED));

    await expect(
      service.createUnit({ id: 5, role: AppRole.USER } as AuthUser, 20, { type: 'BRANCH', name: 'North', tin: '987-654-321-00000' }),
    ).rejects.toThrow('Payment required');
    expect(prisma.companyUnit.create).not.toHaveBeenCalled();
  });

  it('uploads a temporary company logo for a workspace manager', async () => {
    const { logoStorageService, service } = createService();
    logoStorageService.uploadTemporaryLogo.mockResolvedValue({
      fileName: 'staged-logo.png',
      mimeType: 'image/png',
      storagePath: 'company-logos/workspace-user-5/staged-logo.png',
      publicUrl: 'http://localhost:3000/storage/company-logos/workspace-user-5/staged-logo.png',
    });

    const file = {
      buffer: Buffer.from('fake image content'),
      mimetype: 'image/png',
      originalname: 'staged-logo.png',
      size: 1024,
    };

    const result = await service.uploadTemporaryLogo({ id: 5, role: AppRole.SUPER_ADMIN } as AuthUser, file);

    expect(logoStorageService.uploadTemporaryLogo).toHaveBeenCalledWith({
      userId: 5,
      fileBuffer: file.buffer,
      fileName: 'staged-logo.png',
      mimeType: 'image/png',
    });
    expect(result).toEqual({
      message: 'Company logo uploaded successfully.',
      logo: expect.objectContaining({ fileName: 'staged-logo.png' }),
    });
  });
});
