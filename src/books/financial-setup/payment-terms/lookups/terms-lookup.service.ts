import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { Injectable } from '@nestjs/common';
import { TermDateMode, TermStatus } from '#gr8neo/prisma/books';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { TermLookupQueryDto } from '../dto/term-lookup-query.dto';

import { getActiveCompanyId } from '../../../../common/utils/module-access.util';
@Injectable()
export class TermsLookupService {
  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  private get prisma() {
    return this.prismaProvider.persistence;
  }

  async findOptionsForCompanyUser(user: AuthUser, query: TermLookupQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);

    return {
      terms: await this.findOptions({
        companyId,
        search: query.search,
        termType: query.termType,
        dateMode: query.dateMode,
        includeHours: query.includeHours === 'true',
      }),
    };
  }

  async findOptions({
    companyId,
    search,
    termType,
    dateMode,
    includeHours = false,
  }: {
    companyId: number;
    search?: string;
    termType?: TermLookupQueryDto['termType'];
    dateMode?: TermLookupQueryDto['dateMode'];
    includeHours?: boolean;
  }) {
    const normalizedSearch = search?.trim();
    const terms = await this.prisma.term.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: TermStatus.ACTIVE,
        ...(termType ? { termType } : {}),
        ...(dateMode ? { dateMode } : includeHours ? {} : { dateMode: { not: TermDateMode.HOUR } }),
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
