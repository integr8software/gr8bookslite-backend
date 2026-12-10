import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Term, TermDateMode, TermStatus, TermType } from '#gr8neo/prisma/books';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CreateTermDto } from './dto/create-term.dto';
import { GetTermListQueryDto } from './dto/get-term-list-query.dto';
import { ImportTermsDto } from './dto/import-terms.dto';
import { TermLookupQueryDto } from './dto/term-lookup-query.dto';
import { UpdateTermDto } from './dto/update-term.dto';
import { mapTerm } from './mappers/payment-terms.mapper';

import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction, getModulePermissions } from '../../../common/utils/module-permissions.util';
import { throwConflictOnPrismaUniqueError } from '../../../common/utils/prisma-error.util';
import { normalizeWhitespace } from '../../../common/utils/string-normalization.util';
@Injectable()
export class PaymentTermsService {
  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  private get prisma() {
    return this.prismaProvider.persistence;
  }

  async findAll(user: AuthUser, query: GetTermListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'TM', PermissionAction.VIEW, 'You do not have permission to manage term definitions.');

    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;
    const where = this.buildListWhere(companyId, query);
    const orderBy = this.buildOrderBy(query);

    const [terms, total, statistics] = await Promise.all([
      this.prisma.term.findMany({
        where,
        orderBy,
        skip,
        take: limit,
      }),
      this.prisma.term.count({ where }),
      this.getStatistics(companyId),
    ]);

    return {
      terms: await this.mapTermsWithAuditUsers(terms),
      statistics,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      permissions: getModulePermissions(user, companyId, 'TM', { includeImport: true }),
    };
  }

  async findOptions(user: AuthUser, query: TermLookupQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const search = query.search?.trim();

    const terms = await this.prisma.term.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: TermStatus.ACTIVE,
        ...(query.termType ? { termType: query.termType } : {}),
        ...(query.dateMode ? { dateMode: query.dateMode } : {}),
        ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
      },
      select: {
        id: true,
        name: true,
        termType: true,
        dateMode: true,
        period: true,
        status: true,
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });

    return {
      terms: terms.map((term) => ({
        id: term.id.toString(),
        name: term.name,
        termType: term.termType,
        dateMode: term.dateMode,
        period: term.period,
        status: term.status,
      })),
    };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'TM', PermissionAction.VIEW, 'You do not have permission to manage term definitions.');
    const term = await this.findTermOrThrow(companyId, parsePositiveBigIntId(id));

    return {
      term: (await this.mapTermsWithAuditUsers([term]))[0],
      permissions: getModulePermissions(user, companyId, 'TM', { includeImport: true }),
    };
  }

  async create(user: AuthUser, dto: CreateTermDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'TM', PermissionAction.CREATE, 'You do not have permission to manage term definitions.');

    await this.ensureNameAvailable(companyId, dto.name);

    try {
      const term = await this.prisma.term.create({
        data: {
          companyId,
          ...this.toCreateTermData(dto),
          status: dto.status ?? TermStatus.ACTIVE,
          createdByUserId: user.id,
        },
      });

      return {
        message: 'Term created successfully.',
        term: (await this.mapTermsWithAuditUsers([term]))[0],
      };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'A term with this name already exists.');
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: UpdateTermDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'TM', PermissionAction.UPDATE, 'You do not have permission to manage term definitions.');
    const termId = parsePositiveBigIntId(id);

    const existingTerm = await this.findTermOrThrow(companyId, termId);

    if (dto.name !== undefined) {
      await this.ensureNameAvailable(companyId, dto.name, termId);
    }

    try {
      const term = await this.prisma.term.update({
        where: {
          id: termId,
        },
        data: {
          ...this.toTermData(dto, existingTerm),
          updatedByUserId: user.id,
        },
      });

      return {
        message: 'Term updated successfully.',
        term: (await this.mapTermsWithAuditUsers([term]))[0],
      };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'A term with this name already exists.');
      throw error;
    }
  }

  async importTerms(user: AuthUser, dto: ImportTermsDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'TM', PermissionAction.CREATE, 'You do not have permission to manage term definitions.');
    this.ensureNoDuplicateImportNames(dto.terms);

    const existingTerms = await this.prisma.term.findMany({
      where: {
        companyId,
        deletedAt: null,
        name: {
          in: dto.terms.map((term) => term.name.trim()),
          mode: 'insensitive',
        },
      },
      select: {
        name: true,
      },
    });

    if (existingTerms.length > 0) {
      throw new ConflictException(`Term already exists: ${existingTerms[0].name}.`);
    }

    const terms = await this.prisma
      .$transaction(async (tx) => {
        await tx.term.createMany({
          data: dto.terms.map((term) => ({
            companyId,
            ...this.toCreateTermData(term),
            status: term.status ?? TermStatus.ACTIVE,
            createdByUserId: user.id,
          })),
        });

        return tx.term.findMany({
          where: {
            companyId,
            name: {
              in: dto.terms.map((term) => term.name.trim()),
              mode: 'insensitive',
            },
            deletedAt: null,
          },
          orderBy: [{ name: 'asc' }],
        });
      })
      .catch((error: unknown) => {
        // A concurrent save can pass the name check; terms_company_name_key then rejects it.
        throwConflictOnPrismaUniqueError(error, 'A term with this name already exists.');
        throw error;
      });

    return {
      message: `${terms.length} term${terms.length === 1 ? '' : 's'} imported successfully.`,
      terms: await this.mapTermsWithAuditUsers(terms),
    };
  }

  private buildListWhere(companyId: number, query: GetTermListQueryDto): Prisma.TermWhereInput {
    const search = query.search?.trim();

    return {
      companyId,
      deletedAt: null,
      ...(query.termType ? { termType: query.termType } : {}),
      ...(query.dateMode ? { dateMode: query.dateMode } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(search
        ? {
            OR: [{ name: { contains: search, mode: 'insensitive' } }, { description: { contains: search, mode: 'insensitive' } }],
          }
        : {}),
    };
  }

  private async mapTermsWithAuditUsers(terms: Term[]) {
    const userNames = await this.core.auditUserNames(terms.flatMap((term) => [term.createdByUserId, term.updatedByUserId]));

    return terms.map((term) => mapTerm(term, userNames));
  }

  private buildOrderBy(query: GetTermListQueryDto): Prisma.TermOrderByWithRelationInput[] {
    const sortBy = query.sortBy ?? 'name';
    const sortDirection = query.sortDirection ?? 'asc';
    const field = sortBy === 'dateMode' ? 'dateMode' : sortBy === 'termType' ? 'termType' : sortBy;

    return [{ [field]: sortDirection }, { id: 'asc' }];
  }

  private getStatistics(companyId: number) {
    return this.prisma.term
      .groupBy({
        by: ['status', 'termType', 'dateMode'],
        where: {
          companyId,
          deletedAt: null,
        },
        _count: {
          _all: true,
        },
      })
      .then((groups) => {
        const statistics = {
          totalTerms: 0,
          activeTerms: 0,
          inactiveTerms: 0,
          creditTerms: 0,
          cashTerms: 0,
          codTerms: 0,
          advancePaymentTerms: 0,
          dayTerms: 0,
          monthTerms: 0,
          yearTerms: 0,
        };

        for (const group of groups) {
          const count = group._count._all;

          statistics.totalTerms += count;
          if (group.status === TermStatus.ACTIVE) statistics.activeTerms += count;
          if (group.status === TermStatus.INACTIVE) statistics.inactiveTerms += count;
          if (group.termType === TermType.CREDIT) statistics.creditTerms += count;
          if (group.dateMode === TermDateMode.DAY) statistics.dayTerms += count;
          if (group.dateMode === TermDateMode.MONTH) statistics.monthTerms += count;
          if (group.dateMode === TermDateMode.YEAR) statistics.yearTerms += count;
        }

        return statistics;
      });
  }

  private normalizeTermInput<T extends Partial<CreateTermDto>>(input: T, existingTerm?: Term): T {
    const termType = input.termType ?? existingTerm?.termType ?? TermType.CREDIT;

    if (termType !== TermType.CREDIT) {
      return {
        ...input,
        termType,
        period: 0,
        dateMode: TermDateMode.DAY,
      };
    }

    const period = input.period ?? existingTerm?.period;
    if (period !== undefined && period < 1) {
      throw new BadRequestException('Credit terms must specify a period of 1 or greater.');
    }

    return {
      ...input,
      termType,
      downpayment: input.downpayment ?? existingTerm?.downpayment ?? 0,
      downpaymentType: input.downpaymentType ?? existingTerm?.downpaymentType ?? 'PERCENTAGE',
    };
  }

  private toCreateTermData(dto: CreateTermDto) {
    const normalized = this.normalizeTermInput(dto);
    return {
      name: normalized.name.trim(),
      termType: normalized.termType ?? TermType.CREDIT,
      description: normalized.description?.trim() ?? '',
      dateMode: normalized.dateMode ?? TermDateMode.DAY,
      period: normalized.period ?? 0,
      downpayment: normalized.downpayment ?? 0,
      downpaymentType: normalized.downpaymentType ?? 'PERCENTAGE',
    };
  }

  private toTermData(dto: UpdateTermDto, existingTerm: Term) {
    const normalized = this.normalizeTermInput(dto, existingTerm);
    return {
      ...(normalized.name !== undefined ? { name: normalized.name.trim() } : {}),
      ...(normalized.termType !== undefined ? { termType: normalized.termType } : {}),
      ...(normalized.description !== undefined ? { description: normalized.description.trim() } : {}),
      ...(normalized.dateMode !== undefined ? { dateMode: normalized.dateMode } : {}),
      ...(normalized.period !== undefined ? { period: normalized.period } : {}),
      ...(normalized.downpayment !== undefined ? { downpayment: normalized.downpayment } : {}),
      ...(normalized.downpaymentType !== undefined ? { downpaymentType: normalized.downpaymentType } : {}),
      ...(normalized.status !== undefined ? { status: normalized.status } : {}),
    };
  }

  private async findTermOrThrow(companyId: number, termId: bigint) {
    const term = await this.prisma.term.findFirst({
      where: {
        id: termId,
        companyId,
        deletedAt: null,
      },
    });

    if (!term) {
      throw new NotFoundException('Term definition not found.');
    }

    return term;
  }

  private async ensureNameAvailable(companyId: number, name: string, excludedTermId?: bigint) {
    const normalizedName = name.trim();

    if (!normalizedName) {
      throw new BadRequestException('Term name is required.');
    }

    const existingTerm = await this.prisma.term.findFirst({
      where: {
        companyId,
        deletedAt: null,
        id: excludedTermId ? { not: excludedTermId } : undefined,
        name: {
          equals: normalizedName,
          mode: 'insensitive',
        },
      },
      select: {
        id: true,
      },
    });

    if (existingTerm) {
      throw new ConflictException('A term with this name already exists.');
    }
  }

  private ensureNoDuplicateImportNames(terms: CreateTermDto[]) {
    const names = new Set<string>();

    for (const term of terms) {
      const normalizedName = normalizeWhitespace(term.name).toLowerCase();

      if (names.has(normalizedName)) {
        throw new BadRequestException(`Duplicate term in upload: ${term.name.trim()}.`);
      }

      names.add(normalizedName);
    }
  }
}
