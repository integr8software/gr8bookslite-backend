import { Injectable, UnauthorizedException } from '@nestjs/common';
import {
  BillingPaymentPurpose,
  CompanyStatus,
  MembershipStatus,
  SubscriptionInvoiceStatus,
  SubscriptionStatus,
  SystemRole,
  UserStatus,
} from '#gr8neo/prisma/core';
import { JwtPayload } from '../../interfaces/jwt-payload.interface';
import { getSubscriptionAccessDenialReason } from '../../utils/subscription-access.util';
import { CorePrismaService } from '../../../prisma/core-prisma.service';
import { ActiveCompanyAddOnsInclude } from '../entitlements/entitlement.service';
import type { ActiveUserRecord, CompanyAccessContext, MembershipAccessRecord } from './company-access-resolver.types';

@Injectable()
export class CompanyAccessResolver {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  private readonly usableSubscriptionStatuses = [
    SubscriptionStatus.INCOMPLETE,
    SubscriptionStatus.TRIALING,
    SubscriptionStatus.ACTIVE,
    SubscriptionStatus.PAST_DUE,
    SubscriptionStatus.UNPAID,
  ];

  constructor(private readonly prismaProvider: CorePrismaService) {}

  async resolve(payload: JwtPayload): Promise<CompanyAccessContext> {
    if (!payload || typeof payload.sub !== 'number') {
      throw new UnauthorizedException('Invalid or malformed access token payload.');
    }

    const user = await this.getActiveUser(payload.sub, payload.sid);

    if (user.systemRole === SystemRole.SUPER_ADMIN || payload.companyId == null) {
      return {
        user,
        membership: null,
        sessionId: payload.sid,
      };
    }

    const membership = await this.getMembershipAccess(user.id, payload.companyId);

    this.assertMembershipIsUsable(membership);

    return {
      user,
      membership,
      sessionId: payload.sid,
    };
  }

  private async getActiveUser(userId: number, sessionId: string | undefined): Promise<ActiveUserRecord> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        systemRole: true,
        status: true,
        activeSessionId: true,
      },
    });

    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('User account is not active.');
    }

    // A newer login (on any device) replaces the stored session id, which signs this token out.
    if (user.activeSessionId != null && user.activeSessionId !== sessionId) {
      throw new UnauthorizedException({
        message: 'Your account was signed in on another device.',
        code: 'SESSION_REPLACED',
      });
    }

    return {
      id: user.id,
      systemRole: user.systemRole,
    };
  }

  private async getMembershipAccess(userId: number, companyId: number): Promise<MembershipAccessRecord> {
    const membership = await this.prisma.membership.findUnique({
      where: {
        userId_companyId: {
          userId,
          companyId,
        },
      },
      include: {
        company: {
          include: {
            subscriptions: {
              where: {
                status: {
                  in: this.usableSubscriptionStatuses,
                },
                NOT: {
                  status: SubscriptionStatus.INCOMPLETE,
                  invoices: {
                    some: {
                      purpose: BillingPaymentPurpose.ADDITIONAL_COMPANY,
                      status: SubscriptionInvoiceStatus.OPEN,
                    },
                  },
                },
              },
              include: {
                addOns: ActiveCompanyAddOnsInclude,
                plan: {
                  include: {
                    systems: {
                      where: { isEnabled: true, system: { isActive: true } },
                      include: {
                        system: {
                          include: {
                            modules: {
                              where: {
                                isActive: true,
                                module: { isActive: true },
                              },
                              include: {
                                module: {
                                  include: {
                                    permissions: {
                                      where: { isActive: true },
                                      orderBy: { id: 'asc' },
                                    },
                                  },
                                },
                              },
                              orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
                            },
                            sidebarItems: {
                              where: { isVisible: true },
                              include: {
                                module: {
                                  include: {
                                    permissions: {
                                      where: { isActive: true },
                                      orderBy: { id: 'asc' },
                                    },
                                  },
                                },
                              },
                              orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
                            },
                          },
                        },
                      },
                      orderBy: [{ system: { sortOrder: 'asc' } }],
                    },
                  },
                },
              },
              orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }],
              take: 1,
            },
            units: {
              where: {
                isActive: true,
              },
              select: {
                id: true,
              },
              orderBy: {
                id: 'asc',
              },
            },
          },
        },
        companyRole: {
          include: {
            permissions: {
              where: {
                permission: {
                  isActive: true,
                  module: { isActive: true },
                },
              },
              include: {
                permission: {
                  include: { module: true },
                },
              },
            },
          },
        },
        unitAccess: {
          include: {
            companyRole: {
              include: {
                permissions: {
                  where: {
                    permission: {
                      isActive: true,
                      module: { isActive: true },
                    },
                  },
                  include: {
                    permission: {
                      include: { module: true },
                    },
                  },
                },
              },
            },
          },
        },
        permissionOverrides: {
          where: {
            permission: {
              isActive: true,
              module: { isActive: true },
            },
          },
          include: {
            permission: {
              include: { module: true },
            },
          },
        },
      },
    });

    if (!membership) {
      throw new UnauthorizedException('You do not belong to this company.');
    }

    return membership;
  }

  private assertMembershipIsUsable(membership: MembershipAccessRecord): void {
    if (membership.status !== MembershipStatus.ACTIVE) {
      throw new UnauthorizedException('Your company membership is not active.');
    }

    if (!membership.company.isActive) {
      throw new UnauthorizedException('This company is inactive.');
    }

    if (membership.company.status === CompanyStatus.SUSPENDED || membership.company.status === CompanyStatus.FAILED) {
      throw new UnauthorizedException('This company is unavailable.');
    }

    const latestSubscription = membership.company.subscriptions[0];

    if (!latestSubscription) {
      return;
    }

    const denialReason = getSubscriptionAccessDenialReason(latestSubscription, new Date());

    if (denialReason) {
      throw new UnauthorizedException(denialReason);
    }
  }
}
