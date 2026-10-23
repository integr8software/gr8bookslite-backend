import { booksPersistence } from '../../../../../test/helpers/books-persistence';
import { ForbiddenException } from '@nestjs/common';
import { MembershipStatus } from '#gr8neo/prisma/core';
import { AppRole } from '../../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { DebitMemoLookupService } from './debit-memo-lookup.service';

describe('DebitMemoLookupService', () => {
  const mockPrisma = {
    membership: {
      findUnique: jest.fn().mockResolvedValue({ status: MembershipStatus.ACTIVE }),
    },
    tax: {
      findMany: jest.fn().mockResolvedValue([
        {
          id: 1n,
          atc: 'WV010',
          natureOfIncome: 'VAT on goods',
          officialAtcCode: 'WV010',
          sortOrder: 1,
          sourceKey: null,
          status: 'ACTIVE',
          taxAlias: null,
          taxCode: 'WV010',
          taxDescription: 'VAT Goods',
          taxExempt: false,
          taxRate: 0.12,
          taxType: 'INPUT_TAX',
          transactionType: 'PURCHASE',
        },
      ]),
    },
  };

  const mockChartOfAccountsLookupService = {
    findPostingOptionsForCompanyUser: jest.fn().mockResolvedValue({
      accounts: [{ id: '1', accountCode: '2010', accountTitle: 'Accounts Payable' }],
    }),
  };

  const mockPartyLookupService = {
    findOptionsForCompanyUser: jest.fn().mockResolvedValue({
      parties: [{ id: '2', partyCode: 'SUPP01', partyName: 'Supplier 1' }],
    }),
  };

  const mockResponsibilityCenterLookupService = {
    findOptionsForCompanyUser: jest.fn().mockResolvedValue({
      responsibilityCenters: [{ id: '3', code: 'HO', name: 'Head Office' }],
    }),
  };

  const service = new DebitMemoLookupService(
    ...booksPersistence(mockPrisma),
    mockChartOfAccountsLookupService as never,
    mockPartyLookupService as never,
    mockResponsibilityCenterLookupService as never,
  );

  it('throws ForbiddenException when user lacks permission', async () => {
    const user: AuthUser = {
      id: 10,
      email: 'user@example.com',
      companyId: 1,
      role: AppRole.USER,
      permissions: [],
    } as unknown as AuthUser;

    await expect(service.findOptions(user)).rejects.toThrow(ForbiddenException);
  });

  it('returns combined lookup options when user has permission', async () => {
    const adminUser: AuthUser = {
      id: 1,
      email: 'admin@example.com',
      companyId: 1,
      role: AppRole.SUPER_ADMIN,
      permissions: [],
    } as unknown as AuthUser;

    const result = await service.findOptions(adminUser);

    expect(result).toEqual({
      accounts: [{ id: '1', accountCode: '2010', accountTitle: 'Accounts Payable' }],
      parties: [{ id: '2', partyCode: 'SUPP01', partyName: 'Supplier 1' }],
      responsibilityCenters: [{ id: '3', code: 'HO', name: 'Head Office' }],
      taxCodes: [
        expect.objectContaining({
          id: '1',
          taxCode: 'WV010',
          taxRate: '0.12',
        }),
      ],
    });
  });
});
