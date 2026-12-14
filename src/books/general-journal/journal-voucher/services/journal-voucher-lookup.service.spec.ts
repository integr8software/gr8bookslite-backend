import { booksPersistence } from '../../../../../test/helpers/books-persistence';
import { ForbiddenException } from '@nestjs/common';
import { ChartAccountStatus, DefaultAccountTemplateType, TaxStatus } from '#gr8neo/prisma/books';
import { MembershipRole, MembershipStatus } from '#gr8neo/prisma/core';
import { AppRole } from '../../../../common/enums/app-role.enum';
import { PermissionAction } from '../../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { ChartOfAccountsLookupService } from '../../../financial-setup/chart-of-accounts/lookups/chart-of-accounts-lookup.service';
import { PartyLookupService } from '../../../parties/lookups/party-lookup.service';
import { ResponsibilityCenterLookupService } from '../../../financial-setup/responsibility-centers/lookups/responsibility-center-lookup.service';
import { JournalVoucherLookupService } from './journal-voucher-lookup.service';

describe('JournalVoucherLookupService', () => {
  let service: JournalVoucherLookupService;

  const prisma = {
    membership: {
      findUnique: jest.fn(),
    },
    serviceMaintenance: {
      findMany: jest.fn(),
    },
    defaultAccount: {
      findMany: jest.fn(),
    },
    tax: {
      findMany: jest.fn(),
    },
  } as any;

  const chartOfAccountsLookupService = {
    findPostingOptionsForCompanyUser: jest.fn(),
  } as unknown as ChartOfAccountsLookupService;

  const partyLookupService = {
    findOptionsForCompanyUser: jest.fn(),
  } as unknown as PartyLookupService;

  const responsibilityCenterLookupService = {
    findOptionsForCompanyUser: jest.fn(),
  } as unknown as ResponsibilityCenterLookupService;

  const createMockUser = (overrides: Partial<AuthUser> = {}): AuthUser =>
    ({
      id: 10,
      companyId: 5,
      role: AppRole.USER,
      membershipRole: MembershipRole.USER,
      membershipStatus: MembershipStatus.ACTIVE,
      permissions: [`JV:${PermissionAction.VIEW}`],
      ...overrides,
    }) as AuthUser;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new JournalVoucherLookupService(
      ...booksPersistence(prisma),
      chartOfAccountsLookupService,
      partyLookupService,
      responsibilityCenterLookupService,
      { getCashAdvanceSettings: jest.fn().mockResolvedValue({ employeePayableAccountId: null }) } as never,
    );
    (prisma.membership.findUnique as jest.Mock).mockResolvedValue({ status: MembershipStatus.ACTIVE });
  });

  describe('findOptions', () => {
    it('throws ForbiddenException when the user lacks JV module access', async () => {
      const user = createMockUser({ permissions: ['OTHER:view'] });

      await expect(service.findOptions(user)).rejects.toThrow(ForbiddenException);
    });

    it('returns combined accounts, parties, responsibility centers, and formatted tax codes', async () => {
      const user = createMockUser({ permissions: [`JV:${PermissionAction.VIEW}`] });

      (chartOfAccountsLookupService.findPostingOptionsForCompanyUser as jest.Mock).mockResolvedValue({
        accounts: [{ id: '1', accountCode: '1010', accountTitle: 'Cash' }],
        cashAdvanceEmployeePayableAccountId: null,
      });
      (partyLookupService.findOptionsForCompanyUser as jest.Mock).mockResolvedValue({
        parties: [{ id: '2', partyName: 'Acme Corp' }],
      });
      (responsibilityCenterLookupService.findOptionsForCompanyUser as jest.Mock).mockResolvedValue({
        responsibilityCenters: [{ id: '3', name: 'Head Office' }],
      });
      (prisma.tax.findMany as jest.Mock).mockResolvedValue([
        {
          id: 11,
          taxCode: 'VAT-IN',
          taxDescription: 'Input VAT',
          taxRate: 12,
          taxType: 'INPUT VAT',
          transactionType: 'Purchases',
          status: TaxStatus.ACTIVE,
          atc: 'WV010',
          natureOfIncome: null,
          officialAtcCode: 'WV010',
          sortOrder: 1,
          sourceKey: null,
          taxAlias: null,
          taxExempt: false,
        },
      ]);

      const result = await service.findOptions(user);

      expect(result).toEqual({
        accounts: [{ id: '1', accountCode: '1010', accountTitle: 'Cash' }],
        cashAdvanceEmployeePayableAccountId: null,
        parties: [{ id: '2', partyName: 'Acme Corp' }],
        responsibilityCenters: [{ id: '3', name: 'Head Office' }],
        taxCodes: [
          expect.objectContaining({
            id: '11',
            taxCode: 'VAT-IN',
            taxRate: '12',
          }),
        ],
      });
      expect(prisma.tax.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: TaxStatus.ACTIVE,
            OR: expect.arrayContaining([{ transactionType: 'Purchases', taxType: 'FWT' }]),
          }),
        }),
      );
    });
  });

  describe('findMaintenanceTypes', () => {
    it('throws ForbiddenException when the user has no view/create/update access to JV, APV, CV, or DV', async () => {
      const user = createMockUser({ permissions: ['INV:view'] });

      await expect(service.findMaintenanceTypes(user)).rejects.toThrow(ForbiddenException);
    });

    it('returns combined maintenance options mapped correctly from service and default accounts', async () => {
      const user = createMockUser({ permissions: [`APV:${PermissionAction.CREATE}`] });

      (prisma.serviceMaintenance.findMany as jest.Mock).mockResolvedValue([
        {
          id: 101,
          serviceName: 'Consulting Service',
          revenueCoa: {
            id: 201,
            accountCode: '40100',
            accountTitle: 'Consulting Revenues',
          },
        },
      ]);

      (prisma.defaultAccount.findMany as jest.Mock).mockResolvedValue([
        {
          id: 301,
          name: 'Customer Collections',
          type: DefaultAccountTemplateType.COLLECTION,
          revenueCoa: {
            id: 401,
            accountCode: '10200',
            accountTitle: 'Accounts Receivable',
          },
          expenseCoa: null,
        },
        {
          id: 302,
          name: 'Office Supplies Expense',
          type: DefaultAccountTemplateType.EXPENSE,
          revenueCoa: null,
          expenseCoa: {
            id: 501,
            accountCode: '60100',
            accountTitle: 'Office Supplies',
          },
        },
      ]);

      const result = await service.findMaintenanceTypes(user);

      expect(result).toEqual({
        options: [
          {
            id: '101',
            source: 'SERVICE',
            name: 'Consulting Service',
            accountId: '201',
            accountCode: '40100',
            accountTitle: 'Consulting Revenues',
          },
          {
            id: '301',
            source: 'COLLECTION',
            name: 'Customer Collections',
            accountId: '401',
            accountCode: '10200',
            accountTitle: 'Accounts Receivable',
          },
          {
            id: '302',
            source: 'DISBURSEMENT',
            name: 'Office Supplies Expense',
            accountId: '501',
            accountCode: '60100',
            accountTitle: 'Office Supplies',
          },
        ],
      });

      expect(prisma.serviceMaintenance.findMany).toHaveBeenCalledWith({
        where: {
          companyId: 5,
          deletedAt: null,
          status: ChartAccountStatus.ACTIVE,
          OR: [{ revenueCoa: { status: ChartAccountStatus.ACTIVE } }, { expenseCoa: { status: ChartAccountStatus.ACTIVE } }],
        },
        select: {
          id: true,
          serviceName: true,
          revenueCoa: { select: { id: true, accountCode: true, accountTitle: true } },
          expenseCoa: { select: { id: true, accountCode: true, accountTitle: true } },
        },
        orderBy: [{ serviceName: 'asc' }, { id: 'asc' }],
      });

      expect(prisma.defaultAccount.findMany).toHaveBeenCalledWith({
        where: {
          companyId: 5,
          deletedAt: null,
          status: ChartAccountStatus.ACTIVE,
          OR: [
            { type: DefaultAccountTemplateType.COLLECTION, revenueCoa: { status: ChartAccountStatus.ACTIVE } },
            { type: DefaultAccountTemplateType.EXPENSE, expenseCoa: { status: ChartAccountStatus.ACTIVE } },
          ],
        },
        select: {
          id: true,
          name: true,
          type: true,
          revenueCoa: { select: { id: true, accountCode: true, accountTitle: true } },
          expenseCoa: { select: { id: true, accountCode: true, accountTitle: true } },
        },
        orderBy: [{ type: 'asc' }, { name: 'asc' }, { id: 'asc' }],
      });
    });

    it('allows access for users with admin role even without explicit permissions', async () => {
      const adminUser = createMockUser({
        role: AppRole.ADMIN,
        membershipRole: MembershipRole.ADMIN,
        permissions: [],
      });

      (prisma.serviceMaintenance.findMany as jest.Mock).mockResolvedValue([]);
      (prisma.defaultAccount.findMany as jest.Mock).mockResolvedValue([]);

      const result = await service.findMaintenanceTypes(adminUser);
      expect(result).toEqual({ options: [] });
    });
  });
});
