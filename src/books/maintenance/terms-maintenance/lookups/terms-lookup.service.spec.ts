import { booksPersistence } from '../../../../../test/helpers/books-persistence';
import { NotFoundException } from '@nestjs/common';
import { MembershipRole, MembershipStatus } from '#gr8neo/prisma/core';
import { TermDateMode, TermStatus, TermType } from '#gr8neo/prisma/books';
import { AppRole } from '../../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { TermsLookupService } from './terms-lookup.service';

describe('TermsLookupService', () => {
  const prisma = {
    membership: {
      findUnique: jest.fn(),
    },
    term: {
      findMany: jest.fn(),
    },
  };
  const service = new TermsLookupService(...booksPersistence(prisma));

  const user: AuthUser = {
    id: 7,
    companyId: 11,
    role: AppRole.USER,
    systemRole: null as never,
    membershipRole: MembershipRole.USER,
    membershipStatus: MembershipStatus.ACTIVE,
    companyRoleId: null,
    companyRoleCode: null,
    companyRoleName: null,
    accessScope: null,
    enabledModules: [],
    permissions: [],
    userModules: {
      items: [],
      byBranch: [],
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.membership.findUnique.mockResolvedValue({ status: MembershipStatus.ACTIVE });
    prisma.term.findMany.mockResolvedValue([
      {
        id: BigInt(3),
        name: 'Net 30',
        termType: TermType.CREDIT,
        dateMode: TermDateMode.DAY,
        period: 30,
        downpayment: 125.5,
        downpaymentType: 'AMOUNT',
        status: TermStatus.ACTIVE,
        description: 'hidden from lookup',
        createdAt: new Date(),
      },
    ]);
  });

  it('allows active company members without Terms Maintenance VIEW permission', async () => {
    const result = await service.findOptionsForCompanyUser(user, {
      search: ' net ',
      dateMode: TermDateMode.DAY,
    });

    expect(prisma.membership.findUnique).toHaveBeenCalledWith({
      where: {
        userId_companyId: {
          userId: user.id,
          companyId: user.companyId,
        },
      },
      select: {
        status: true,
      },
    });
    expect(prisma.term.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          companyId: user.companyId,
          deletedAt: null,
          status: TermStatus.ACTIVE,
          dateMode: TermDateMode.DAY,
          name: {
            contains: 'net',
            mode: 'insensitive',
          },
        }),
        select: {
          id: true,
          name: true,
          termType: true,
          dateMode: true,
          period: true,
          downpayment: true,
          downpaymentType: true,
          status: true,
        },
      }),
    );
    expect(result).toEqual({
      terms: [
        {
          id: '3',
          name: 'Net 30',
          termType: TermType.CREDIT,
          dateMode: TermDateMode.DAY,
          period: 30,
          downpayment: 125.5,
          downpaymentType: 'AMOUNT',
          status: TermStatus.ACTIVE,
        },
      ],
    });
    expect(result.terms[0]).not.toHaveProperty('description');
    expect(result.terms[0]).not.toHaveProperty('createdAt');
  });

  it('rejects inactive company membership', async () => {
    prisma.membership.findUnique.mockResolvedValue({ status: MembershipStatus.SUSPENDED });

    await expect(service.findOptionsForCompanyUser(user, {})).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.term.findMany).not.toHaveBeenCalled();
  });

  it('filters by termType when specified in lookup query', async () => {
    const result = await service.findOptionsForCompanyUser(user, {
      termType: TermType.CREDIT,
    });

    expect(prisma.term.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          companyId: user.companyId,
          deletedAt: null,
          status: TermStatus.ACTIVE,
          termType: TermType.CREDIT,
        }),
      }),
    );
    expect(result.terms).toHaveLength(1);
    expect(result.terms[0].termType).toBe(TermType.CREDIT);
  });
});
