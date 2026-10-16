import { Injectable, NotFoundException } from '@nestjs/common';
import { cleanCurrencyCode } from '../utils/string-normalization.util';
import { CorePrismaService } from '../../prisma/core-prisma.service';

type PrismaClientLike = {
  company: { findUnique(args: { where: { id: number }; select: { baseCurrencyCode: true } }): Promise<{ baseCurrencyCode: string | null } | null> };
};

@Injectable()
export class CompanyCurrencyService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(private readonly prismaProvider: CorePrismaService) {}

  async getBaseCurrencyCode(companyId: number, client: PrismaClientLike = this.prisma) {
    const company = await client.company.findUnique({
      where: { id: companyId },
      select: { baseCurrencyCode: true },
    });

    if (!company) {
      throw new NotFoundException('Company not found.');
    }

    return cleanCurrencyCode(company.baseCurrencyCode) ?? 'PHP';
  }
}
