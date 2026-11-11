import { Injectable } from '@nestjs/common';
import { MembershipStatus } from '#gr8neo/prisma/core';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CorePrismaService } from '../../../prisma/core-prisma.service';
import type { WorkspaceBillingPaymentMethodItemResponseDto, WorkspaceBillingSubscriptionsResponseDto } from './dto/workspace-billing-subscription-response.dto';
import {
  buildWorkspaceBillingSubscriptionSummary,
  mapWorkspaceBillingCompanySubscription,
  mapWorkspaceBillingPaymentMethod,
} from './mappers/workspace-billing-subscription.mapper';
import { WorkspaceBillingSubscriptionCompanyInclude } from './prisma/workspace-billing-subscription.include';

@Injectable()
export class WorkspaceBillingSubscriptionsService {
  private get prisma() {
    return this.prismaProvider?.persistence ?? (this.prismaProvider as unknown as CorePrismaService['persistence']);
  }

  constructor(private readonly prismaProvider: CorePrismaService) {}

  async findAll(user: AuthUser): Promise<WorkspaceBillingSubscriptionsResponseDto> {
    const companies = await this.prisma.company.findMany({
      where:
        user.role === AppRole.SUPER_ADMIN
          ? undefined
          : {
              memberships: {
                some: {
                  userId: user.id,
                  status: {
                    not: MembershipStatus.REMOVED,
                  },
                },
              },
            },
      include: WorkspaceBillingSubscriptionCompanyInclude,
      orderBy: { createdAt: 'desc' },
    });

    const now = new Date();
    const mappedCompanies = companies.map((company) => mapWorkspaceBillingCompanySubscription(company, now));
    const summary = buildWorkspaceBillingSubscriptionSummary(mappedCompanies);

    const paymentMethodsByExternalId = new Map<string, WorkspaceBillingPaymentMethodItemResponseDto>();
    for (const company of companies) {
      for (const method of company.billingPaymentMethods) {
        if (!paymentMethodsByExternalId.has(method.externalPaymentMethodId)) {
          paymentMethodsByExternalId.set(method.externalPaymentMethodId, mapWorkspaceBillingPaymentMethod(method));
        }
      }
    }

    return {
      summary,
      companies: mappedCompanies,
      paymentMethods: [...paymentMethodsByExternalId.values()],
    };
  }
}
