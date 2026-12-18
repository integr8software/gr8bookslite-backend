import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';

export type QueryGeneratorFilters = {
  from?: string;
  to?: string;
  books?: string[];
  reportType?: 'summary' | 'detailed';
  accountIds?: string[];
  accountGroups?: string[];
  responsibilityCenterId?: string;
  sortBy?: 'date' | 'reference' | 'accountCode' | 'accountTitle';
};

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const maximumLines = 10000;

@Injectable()
export class QueryGeneratorService {
  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  private async access(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'QG', PermissionAction.VIEW, 'You do not have permission to view Query Generator.');
    return companyId;
  }

  async options(user: AuthUser) {
    const companyId = await this.access(user);
    const db = this.prismaProvider.persistence;
    const [accounts, centers, books] = await Promise.all([
      db.chartAccount.findMany({
        where: { companyId, deletedAt: null },
        select: { id: true, accountCode: true, accountTitle: true, accountType: true, accountGroup: true },
        orderBy: { accountCode: 'asc' },
      }),
      db.responsibilityCenter.findMany({ where: { companyId, deletedAt: null }, select: { id: true, code: true, name: true }, orderBy: { name: 'asc' } }),
      db.journalEntryHeader.findMany({
        where: { companyId, status: 'Posted' },
        distinct: ['referenceType'],
        select: { referenceType: true },
        orderBy: { referenceType: 'asc' },
      }),
    ]);
    return {
      accounts: accounts.map((account) => ({ ...account, id: String(account.id) })),
      centers: centers.map((center) => ({ ...center, id: String(center.id) })),
      books: books.map((book) => book.referenceType),
    };
  }

  async generate(user: AuthUser, filters: QueryGeneratorFilters) {
    const companyId = await this.access(user);
    if (!datePattern.test(filters.from ?? '') || !datePattern.test(filters.to ?? '')) {
      throw new BadRequestException('Enter valid From and To dates.');
    }
    const from = new Date(`${filters.from}T00:00:00.000Z`);
    const to = new Date(`${filters.to}T00:00:00.000Z`);
    if (
      Number.isNaN(from.getTime()) ||
      Number.isNaN(to.getTime()) ||
      from.toISOString().slice(0, 10) !== filters.from ||
      to.toISOString().slice(0, 10) !== filters.to ||
      from > to
    ) {
      throw new BadRequestException('Enter a valid date range.');
    }
    if (filters.reportType && !['summary', 'detailed'].includes(filters.reportType)) throw new BadRequestException('Invalid report type.');
    const books = Array.isArray(filters.books) ? filters.books.filter((book) => typeof book === 'string' && book.length <= 20) : [];
    let accountIds = Array.isArray(filters.accountIds) ? filters.accountIds.map((id) => this.parseId(id)) : [];
    if (Array.isArray(filters.accountGroups) && filters.accountGroups.length) {
      const accounts = await this.prismaProvider.persistence.chartAccount.findMany({
        where: { companyId, deletedAt: null },
        select: { id: true, accountGroup: true },
      });
      const groupIds = accounts
        .filter(
          (account) =>
            Array.isArray(account.accountGroup) && account.accountGroup.some((group) => typeof group === 'string' && filters.accountGroups!.includes(group)),
        )
        .map((account) => account.id);
      accountIds = accountIds.length ? accountIds.filter((id) => groupIds.includes(id)) : groupIds;
      if (!accountIds.length) return { rows: [], lineCount: 0, totalDebit: 0, totalCredit: 0 };
    }
    const centerId = filters.responsibilityCenterId ? this.parseId(filters.responsibilityCenterId) : undefined;
    const where: Prisma.JournalEntryDetailWhereInput = {
      companyId,
      ...(accountIds.length ? { accountId: { in: accountIds } } : {}),
      ...(centerId ? { responsibilityCenterId: centerId } : {}),
      journalEntryHeader: {
        companyId,
        status: 'Posted',
        transactionDate: { gte: from, lt: new Date(to.getTime() + 86400000) },
        ...(books.length ? { referenceType: { in: books } } : {}),
      },
    };
    const db = this.prismaProvider.persistence;
    const count = await db.journalEntryDetail.count({ where });
    if (count > maximumLines) throw new BadRequestException(`This query has ${count} lines. Narrow the filters to ${maximumLines} lines or fewer.`);
    const details = await db.journalEntryDetail.findMany({
      where,
      include: {
        journalEntryHeader: { select: { transactionDate: true, referenceType: true, referenceNo: true, jeno: true } },
        account: { select: { accountType: true } },
      },
      orderBy: [{ journalEntryHeader: { transactionDate: 'asc' } }, { jeno: 'asc' }, { lineNumber: 'asc' }],
    });
    const mapped = details.map((detail) => ({
      date: detail.journalEntryHeader.transactionDate.toISOString().slice(0, 10),
      referenceType: detail.journalEntryHeader.referenceType,
      referenceNo: detail.journalEntryHeader.referenceNo ?? String(detail.journalEntryHeader.jeno),
      accountCode: detail.accountCodeSnapshot,
      accountTitle: detail.accountTitleSnapshot,
      accountType: detail.account?.accountType ?? null,
      particulars: detail.particulars ?? '',
      costCenter: detail.responsibilityCenterSnapshot ?? '',
      debit: Number(detail.debit),
      credit: Number(detail.credit),
    }));
    const rows =
      filters.reportType === 'detailed'
        ? mapped
        : Array.from(
            mapped
              .reduce((groups, row) => {
                const key = `${row.accountCode}\u0000${row.accountTitle}`;
                const current = groups.get(key);
                if (current) {
                  current.debit += row.debit;
                  current.credit += row.credit;
                } else groups.set(key, { ...row, date: '', referenceType: '', referenceNo: '', particulars: '', costCenter: '' });
                return groups;
              }, new Map<string, (typeof mapped)[number]>())
              .values(),
          );
    const sortBy = filters.sortBy ?? 'accountCode';
    if (!['date', 'reference', 'accountCode', 'accountTitle'].includes(sortBy)) throw new BadRequestException('Invalid sort order.');
    const effectiveSortBy = filters.reportType === 'detailed' ? sortBy : sortBy === 'accountTitle' ? 'accountTitle' : 'accountCode';
    rows.sort((a, b) =>
      effectiveSortBy === 'date'
        ? a.date.localeCompare(b.date) || a.referenceNo.localeCompare(b.referenceNo)
        : effectiveSortBy === 'reference'
          ? a.referenceNo.localeCompare(b.referenceNo)
          : a[effectiveSortBy].localeCompare(b[effectiveSortBy]),
    );
    return {
      rows,
      lineCount: count,
      totalDebit: mapped.reduce((total, row) => total + row.debit, 0),
      totalCredit: mapped.reduce((total, row) => total + row.credit, 0),
    };
  }

  private parseId(value: string) {
    if (!/^\d+$/.test(value)) throw new BadRequestException('Invalid account or cost center ID.');
    return BigInt(value);
  }
}
