import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { CompanyUnitType } from '#gr8neo/prisma/core';
import { ChartAccountStatus, FundClassification, FundStatus, Prisma, ProjectMaintenanceStatus, ResponsibilityCenterStatus } from '#gr8neo/prisma/books';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { AuditLogDetails, getAuditTrail, writeModuleAuditEvent } from '../../../common/utils/audit-trail.util';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction, getModulePermissions } from '../../../common/utils/module-permissions.util';
import { throwConflictOnPrismaUniqueError } from '../../../common/utils/prisma-error.util';
import { cleanCurrencyCode, cleanOptional } from '../../../common/utils/string-normalization.util';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { resolveTransactionNumberForCompanyBranch } from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import {
  CreateFundMaintenanceDto,
  GetFundMaintenanceListQueryDto,
  GetFundMaintenanceOptionsQueryDto,
  UpdateFundMaintenanceDto,
  UpdateFundMaintenanceStatusDto,
} from './dto/fund-maintenance.dto';
import { FundInclude, FundWithRelations, mapFund, mapFundReference } from './mappers/fund-maintenance.mapper';
import { resolveFundCustodian } from './utils/fund-maintenance-custodian.util';

export const FundMaintenanceModuleCode = 'FUND';
/** Fund codes use one numbering-only sequence per classification (default prefixes PCF / RFF). */
export const FundMaintenanceNumberingModuleCodes: Record<FundClassification, string> = {
  PETTY_CASH: 'PCF',
  REVOLVING_FUND: 'RFF',
};
const AuditConfig = { module: 'Fund Maintenance', entityType: 'Fund' };
const PermissionMessage = 'You do not have permission to manage funds.';

type PrismaWrite = Prisma.TransactionClient;

/**
 * Custodian, responsibility center, currency and classification are fixed once a fund leaves PENDING_FUNDING:
 * changing them needs a controlled turnover or reassignment (not built yet), never a direct edit.
 */
const LockedAfterFundingFields = ['classification', 'custodianPartyId', 'responsibilityCenterId', 'currencyCode', 'branchUnitId'] as const;

@Injectable()
export class FundMaintenanceService {
  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly companyCurrencyService: CompanyCurrencyService,
  ) {}

  private get prisma() {
    return this.prismaProvider.persistence;
  }

  async findAll(user: AuthUser, query: GetFundMaintenanceListQueryDto) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const where = this.buildListWhere(companyId, query);
    const sortBy = query.sortBy ?? 'fundCode';
    const sortDirection = query.sortDirection ?? 'asc';

    const [funds, total, statistics] = await Promise.all([
      this.prisma.fund.findMany({
        where,
        include: FundInclude,
        orderBy: [{ [sortBy]: sortDirection }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.fund.count({ where }),
      this.getStatistics(companyId, query.branchUnitId),
    ]);

    return {
      funds: await this.mapWithAuditUsers(funds),
      statistics,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
      permissions: getModulePermissions(user, companyId, FundMaintenanceModuleCode),
    };
  }

  /** Funds a transaction can reference. Any user of the company can read them; the consuming module checks its own permission. */
  async findOptions(user: AuthUser, query: GetFundMaintenanceOptionsQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const funds = await this.prisma.fund.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: { in: query.statuses?.length ? query.statuses : [FundStatus.ACTIVE] },
        ...(query.classification ? { classification: query.classification } : {}),
        ...(query.branchUnitId ? { branchUnitId: query.branchUnitId } : {}),
      },
      include: FundInclude,
      orderBy: [{ fundName: 'asc' }, { id: 'asc' }],
    });
    return { funds: funds.map(mapFundReference) };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    const fund = await this.findOrThrow(this.prisma, companyId, parsePositiveBigIntId(id, 'Fund ID'));
    return {
      fund: (await this.mapWithAuditUsers([fund]))[0],
      permissions: getModulePermissions(user, companyId, FundMaintenanceModuleCode),
    };
  }

  async create(user: AuthUser, dto: CreateFundMaintenanceDto) {
    const companyId = await this.authorize(user, PermissionAction.CREATE);
    const fundName = this.normalizeName(dto.fundName);
    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const currencyCode = cleanCurrencyCode(dto.currencyCode) ?? (await this.companyCurrencyService.getBaseCurrencyCode(companyId));

    try {
      const fund = await this.prisma.$transaction(async (tx) => {
        const custodian = await resolveFundCustodian(tx, companyId, dto.custodianPartyId);
        const references = await this.resolveReferences(tx, companyId, {
          responsibilityCenterId: dto.responsibilityCenterId,
          projectId: dto.projectId,
          fundAccountId: dto.fundAccountId,
        });
        await this.ensureNameAvailable(tx, companyId, fundName);
        const fundCode = await resolveTransactionNumberForCompanyBranch(
          tx,
          {
            branchUnitId,
            companyId,
            moduleCode: FundMaintenanceNumberingModuleCodes[dto.classification],
            requestedTransactionNumber: null,
            isIssued: (value) => this.isFundCodeUsed(tx, companyId, value),
          },
          this.core.numberingReferences(),
        );

        const created = await tx.fund.create({
          data: {
            companyId,
            branchUnitId,
            fundCode,
            fundName,
            classification: dto.classification,
            custodianPartyId: custodian.id,
            responsibilityCenterId: references.responsibilityCenterId!,
            projectId: references.projectId ?? null,
            currencyCode,
            fundAccountId: references.fundAccountId!,
            remarks: cleanOptional(dto.remarks) ?? null,
            status: FundStatus.PENDING_FUNDING,
            createdByUserId: user.id,
          },
          include: FundInclude,
        });
        await this.writeAudit(user, companyId, created, 'CREATE', `Created fund ${fundCode}.`, { custodian: custodian.name }, tx);
        return created;
      });
      return { message: 'Fund created successfully.', fund: (await this.mapWithAuditUsers([fund]))[0] };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'A fund with this code or name already exists.');
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: UpdateFundMaintenanceDto) {
    const companyId = await this.authorize(user, PermissionAction.UPDATE);
    const fundId = parsePositiveBigIntId(id, 'Fund ID');

    try {
      const fund = await this.prisma.$transaction(async (tx) => {
        const existing = await this.findOrThrow(tx, companyId, fundId);
        if (existing.status === FundStatus.CLOSED) throw new BadRequestException('A closed fund cannot be edited.');
        const branchUnitId = dto.branchUnitId !== undefined ? await this.resolveBranchUnitId(companyId, dto.branchUnitId) : existing.branchUnitId;
        const currencyCode = dto.currencyCode !== undefined ? (cleanCurrencyCode(dto.currencyCode) ?? existing.currencyCode) : existing.currencyCode;
        const next = {
          classification: dto.classification ?? existing.classification,
          custodianPartyId: dto.custodianPartyId !== undefined ? parsePositiveBigIntId(dto.custodianPartyId, 'Custodian Party ID') : existing.custodianPartyId,
          responsibilityCenterId:
            dto.responsibilityCenterId !== undefined
              ? parsePositiveBigIntId(dto.responsibilityCenterId, 'Responsibility Center ID')
              : existing.responsibilityCenterId,
          currencyCode,
          branchUnitId,
        };
        if (existing.status !== FundStatus.PENDING_FUNDING) this.assertLockedFieldsUnchanged(existing, next);
        if (next.classification !== existing.classification) {
          throw new BadRequestException('The Fund Type cannot change after the fund is created because the fund code follows it.');
        }

        const custodianChanged = next.custodianPartyId !== existing.custodianPartyId;
        const custodian = custodianChanged ? await resolveFundCustodian(tx, companyId, next.custodianPartyId) : null;
        const references = await this.resolveReferences(tx, companyId, {
          responsibilityCenterId: next.responsibilityCenterId !== existing.responsibilityCenterId ? next.responsibilityCenterId.toString() : undefined,
          projectId: dto.projectId,
          fundAccountId: dto.fundAccountId !== undefined && dto.fundAccountId !== existing.fundAccountId.toString() ? dto.fundAccountId : undefined,
        });
        const fundName = dto.fundName !== undefined ? this.normalizeName(dto.fundName) : existing.fundName;
        if (fundName.toLowerCase() !== existing.fundName.toLowerCase()) await this.ensureNameAvailable(tx, companyId, fundName, fundId);

        const updated = await tx.fund.update({
          where: { id: fundId },
          data: {
            fundName,
            branchUnitId,
            currencyCode,
            ...(custodian ? { custodianPartyId: custodian.id } : {}),
            ...(references.responsibilityCenterId ? { responsibilityCenterId: references.responsibilityCenterId } : {}),
            ...(dto.projectId !== undefined ? { projectId: references.projectId ?? null } : {}),
            ...(references.fundAccountId ? { fundAccountId: references.fundAccountId } : {}),
            ...(dto.remarks !== undefined ? { remarks: cleanOptional(dto.remarks) ?? null } : {}),
            updatedByUserId: user.id,
          },
          include: FundInclude,
        });
        await this.writeAudit(user, companyId, updated, 'UPDATE', `Updated fund ${updated.fundCode}.`, this.describeChanges(existing, updated), tx);
        return updated;
      });
      return { message: 'Fund updated successfully.', fund: (await this.mapWithAuditUsers([fund]))[0] };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'A fund with this code or name already exists.');
      throw error;
    }
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateFundMaintenanceStatusDto) {
    const companyId = await this.authorize(user, PermissionAction.UPDATE);
    const fundId = parsePositiveBigIntId(id, 'Fund ID');

    const fund = await this.prisma.$transaction(async (tx) => {
      const existing = await this.findOrThrow(tx, companyId, fundId);
      const allowed =
        (existing.status === FundStatus.ACTIVE && dto.status === FundStatus.SUSPENDED) ||
        (existing.status === FundStatus.SUSPENDED && dto.status === FundStatus.ACTIVE);
      if (!allowed) throw new BadRequestException(`A ${this.statusLabel(existing.status)} fund cannot be set to ${this.statusLabel(dto.status)}.`);

      const updated = await tx.fund.update({ where: { id: fundId }, data: { status: dto.status, updatedByUserId: user.id }, include: FundInclude });
      const verb = dto.status === FundStatus.SUSPENDED ? 'Suspended' : 'Reactivated';
      await this.writeAudit(
        user,
        companyId,
        updated,
        dto.status === FundStatus.SUSPENDED ? 'SUSPEND' : 'REACTIVATE',
        `${verb} fund ${updated.fundCode}.`,
        {},
        tx,
      );
      return updated;
    });

    return {
      message: `Fund ${dto.status === FundStatus.SUSPENDED ? 'suspended' : 'reactivated'} successfully.`,
      fund: (await this.mapWithAuditUsers([fund]))[0],
    };
  }

  async getAuditTrail(user: AuthUser, id: string, includeAll = false) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    const fund = await this.findOrThrow(this.prisma, companyId, parsePositiveBigIntId(id, 'Fund ID'));
    return getAuditTrail(this.core, { companyId, entityType: AuditConfig.entityType, entityId: fund.id, ...(includeAll ? {} : { take: 6 }) });
  }

  private assertLockedFieldsUnchanged(existing: FundWithRelations, next: Record<(typeof LockedAfterFundingFields)[number], string | bigint | number | null>) {
    const labels: Record<(typeof LockedAfterFundingFields)[number], string> = {
      classification: 'Fund Type',
      custodianPartyId: 'Custodian',
      responsibilityCenterId: 'Responsibility Center',
      currencyCode: 'Currency',
      branchUnitId: 'Branch',
    };
    for (const field of LockedAfterFundingFields) {
      if (String(existing[field] ?? '') !== String(next[field] ?? '')) {
        throw new BadRequestException(`The ${labels[field]} of a ${this.statusLabel(existing.status)} fund cannot be changed directly.`);
      }
    }
  }

  private describeChanges(before: FundWithRelations, after: FundWithRelations): AuditLogDetails {
    const changes: AuditLogDetails = {};
    if (before.fundName !== after.fundName) changes.fundName = `${before.fundName} -> ${after.fundName}`;
    if (before.custodianPartyId !== after.custodianPartyId) changes.custodian = `${before.custodianParty.partyCodeNo} -> ${after.custodianParty.partyCodeNo}`;
    if (before.responsibilityCenterId !== after.responsibilityCenterId) {
      changes.responsibilityCenter = `${before.responsibilityCenter.code} -> ${after.responsibilityCenter.code}`;
    }
    if (before.fundAccountId !== after.fundAccountId) changes.fundAccount = `${before.fundAccount.accountCode} -> ${after.fundAccount.accountCode}`;
    if (before.currencyCode !== after.currencyCode) changes.currency = `${before.currencyCode} -> ${after.currencyCode}`;
    return changes;
  }

  /**
   * Responsibility center and fund account must be active records of this company; the project is optional.
   * Only ids that are being set are checked, so an existing assignment that later became inactive stays valid.
   */
  private async resolveReferences(tx: PrismaWrite, companyId: number, input: { responsibilityCenterId?: string; projectId?: string; fundAccountId?: string }) {
    let responsibilityCenterId: bigint | undefined;
    let projectId: bigint | null | undefined;
    let fundAccountId: bigint | undefined;

    if (input.responsibilityCenterId !== undefined) {
      responsibilityCenterId = parsePositiveBigIntId(input.responsibilityCenterId, 'Responsibility Center ID');
      const center = await tx.responsibilityCenter.findFirst({ where: { id: responsibilityCenterId, companyId, deletedAt: null }, select: { status: true } });
      if (!center) throw new BadRequestException('Select a Responsibility Center from this company.');
      if (center.status !== ResponsibilityCenterStatus.ACTIVE) throw new BadRequestException('The Responsibility Center is inactive.');
    }

    if (input.projectId !== undefined) {
      const cleaned = cleanOptional(input.projectId);
      projectId = cleaned ? parsePositiveBigIntId(cleaned, 'Project ID') : null;
      if (projectId) {
        const project = await tx.projectMaintenance.findFirst({ where: { id: projectId, companyId, deletedAt: null }, select: { status: true } });
        if (!project) throw new BadRequestException('Select a Project from this company.');
        if (project.status !== ProjectMaintenanceStatus.ACTIVE) throw new BadRequestException('The Project is inactive.');
      }
    }

    if (input.fundAccountId !== undefined) {
      fundAccountId = parsePositiveBigIntId(input.fundAccountId, 'Fund Account ID');
      const account = await tx.chartAccount.findFirst({
        where: { id: fundAccountId, companyId, deletedAt: null },
        select: { status: true, isPostingAccount: true },
      });
      if (!account) throw new BadRequestException('Select a Fund Account from this company.');
      if (account.status !== ChartAccountStatus.ACTIVE) throw new BadRequestException('The Fund Account is inactive.');
      if (!account.isPostingAccount) throw new BadRequestException('The Fund Account must be a posting account.');
    }

    return { responsibilityCenterId, projectId, fundAccountId };
  }

  private async authorize(user: AuthUser, action: PermissionAction) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, FundMaintenanceModuleCode, action, PermissionMessage);
    return companyId;
  }

  private buildListWhere(companyId: number, query: GetFundMaintenanceListQueryDto): Prisma.FundWhereInput {
    const search = query.search?.trim();
    return {
      companyId,
      deletedAt: null,
      ...(query.classification ? { classification: query.classification } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.branchUnitId ? { branchUnitId: query.branchUnitId } : {}),
      ...(query.custodianPartyId ? { custodianPartyId: parsePositiveBigIntId(query.custodianPartyId, 'Custodian Party ID') } : {}),
      ...(query.responsibilityCenterId ? { responsibilityCenterId: parsePositiveBigIntId(query.responsibilityCenterId, 'Responsibility Center ID') } : {}),
      ...(search
        ? {
            OR: [
              { fundCode: { contains: search, mode: 'insensitive' } },
              { fundName: { contains: search, mode: 'insensitive' } },
              { custodianParty: { partyName: { contains: search, mode: 'insensitive' } } },
              { custodianParty: { firstName: { contains: search, mode: 'insensitive' } } },
              { custodianParty: { lastName: { contains: search, mode: 'insensitive' } } },
              { custodianParty: { partyCodeNo: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
  }

  private async getStatistics(companyId: number, branchUnitId?: number) {
    const groups = await this.prisma.fund.groupBy({
      by: ['status'],
      where: { companyId, deletedAt: null, ...(branchUnitId ? { branchUnitId } : {}) },
      _count: { _all: true },
    });
    const statistics = { totalFunds: 0, activeFunds: 0, pendingFundingFunds: 0, suspendedFunds: 0, closedFunds: 0 };
    for (const group of groups) {
      statistics.totalFunds += group._count._all;
      if (group.status === FundStatus.ACTIVE) statistics.activeFunds += group._count._all;
      if (group.status === FundStatus.PENDING_FUNDING) statistics.pendingFundingFunds += group._count._all;
      if (group.status === FundStatus.SUSPENDED) statistics.suspendedFunds += group._count._all;
      if (group.status === FundStatus.CLOSED) statistics.closedFunds += group._count._all;
    }
    return statistics;
  }

  private async mapWithAuditUsers(funds: FundWithRelations[]) {
    const userNames = await this.core.auditUserNames(funds.flatMap((fund) => [fund.createdByUserId, fund.updatedByUserId]));
    return funds.map((fund) => mapFund(fund, userNames));
  }

  private normalizeName(value: string) {
    const name = value.trim().replace(/\s+/g, ' ');
    if (!name) throw new BadRequestException('Fund Name is required.');
    return name;
  }

  private async findOrThrow(client: Pick<PrismaWrite, 'fund'>, companyId: number, id: bigint) {
    const fund = await client.fund.findFirst({ where: { id, companyId, deletedAt: null }, include: FundInclude });
    if (!fund) throw new NotFoundException('Fund not found.');
    return fund;
  }

  private async ensureNameAvailable(client: Pick<PrismaWrite, 'fund'>, companyId: number, fundName: string, excludedId?: bigint) {
    const duplicate = await client.fund.findFirst({
      where: { companyId, fundName: { equals: fundName, mode: 'insensitive' }, ...(excludedId ? { id: { not: excludedId } } : {}) },
      select: { id: true },
    });
    if (duplicate) throw new ConflictException(`Fund name ${fundName} already exists.`);
  }

  private async isFundCodeUsed(client: Pick<PrismaWrite, 'fund'>, companyId: number, fundCode: string) {
    return (await client.fund.count({ where: { companyId, fundCode } })) > 0;
  }

  private async resolveBranchUnitId(companyId: number, branchUnitId?: number): Promise<number> {
    const unit = await this.core.findFirstCompanyUnit({
      where: {
        companyId,
        isActive: true,
        ...(branchUnitId ? { id: branchUnitId } : {}),
        type: { in: [CompanyUnitType.HEAD_OFFICE, CompanyUnitType.BRANCH, CompanyUnitType.SATELLITE] },
      },
      orderBy: [{ type: 'asc' }, { name: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    if (!unit) throw new BadRequestException('Select an active branch.');
    return unit.id;
  }

  private statusLabel(status: FundStatus) {
    return status.toLowerCase().replace(/_/g, ' ');
  }

  private writeAudit(
    user: AuthUser,
    companyId: number,
    fund: { id: bigint; fundCode: string },
    action: string,
    description: string,
    details: AuditLogDetails,
    client: PrismaWrite,
  ) {
    return writeModuleAuditEvent(this.core, AuditConfig, { user, companyId, recordId: fund.id, transNo: fund.fundCode, action, description, details, client });
  }
}
