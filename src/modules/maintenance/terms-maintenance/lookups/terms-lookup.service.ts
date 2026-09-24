import { Injectable } from '@nestjs/common';
import { TermStatus } from '@prisma/client';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { PrismaService } from '../../../../prisma/prisma.service';
import { TermLookupQueryDto } from '../dto/term-lookup-query.dto';

import { ensureActiveCompanyAccess, getActiveCompanyId } from '../../../../common/utils/module-access.util';
@Injectable()
export class TermsLookupService {
  constructor(private readonly prisma: PrismaService) {}

  async findOptionsForCompanyUser(user: AuthUser, query: TermLookupQueryDto) {
    const companyId = getActiveCompanyId(user);
    await ensureActiveCompanyAccess(this.prisma, user, companyId);

    return {
      terms: await this.findOptions({
        companyId,
        search: query.search,
        termType: query.termType,
        dateMode: query.dateMode,
      }),
    };
  }

  async findOptions({
    companyId,
    search,
    termType,
    dateMode,
  }: {
    companyId: number;
    search?: string;
    termType?: TermLookupQueryDto['termType'];
    dateMode?: TermLookupQueryDto['dateMode'];
  }) {
    const normalizedSearch = search?.trim();
    const terms = await this.prisma.term.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: TermStatus.ACTIVE,
        ...(termType ? { termType } : {}),
        ...(dateMode ? { dateMode } : {}),
        ...(normalizedSearch ? { name: { contains: normalizedSearch, mode: 'insensitive' } } : {}),
      },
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
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });

    return terms.map((term) => ({
      id: term.id.toString(),
      name: term.name,
      termType: term.termType,
      dateMode: term.dateMode,
      period: term.period,
      downpayment: Number(term.downpayment ?? 0),
      downpaymentType: term.downpaymentType,
      status: term.status,
    }));
  }
}
