import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import {
  PartyClassification,
  PartyStatus,
  PartyType,
  PostDatedCheckStatus,
  PostDatedCheckType,
  Prisma,
  TransactionNumberInputMode,
} from '#gr8neo/prisma/books';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { SystemGeneratedAuditLabel } from '../../../common/utils/audit-user.util';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId, hasReservedRoleAccess } from '../../../common/utils/module-access.util';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { RealtimeService } from '../../../core/realtime/realtime.service';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { resolveSubmissionApproval } from '../../system-administration/approval-management/utils/approval-rule-match.util';
import {
  resolveTransactionNumberSequenceForCompanyBranch,
  suggestTemporaryTransactionNumberForCompanyBranch,
} from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import type {
  CreatePostDatedCheckDto,
  PostDatedCheckDetailInputDto,
  PostDatedCheckDetailResponseDto,
  PostDatedCheckMonitoringResponseDto,
  PostDatedCheckPermissionsResponseDto,
  PostDatedCheckResponseDto,
  PostDatedCheckStatusValue,
  PostDatedCheckTypeValue,
  SavePostDatedCheckDto,
  UpdatePostDatedCheckDto,
} from './dto/post-dated-check.dto';
import { assertPostDatedCheckBranchAccess } from './utils/post-dated-check-access';
import {
  assertPostDatedCheckReady,
  buildActiveCheckKey,
  endReleasedCheckCustody,
  freePostDatedCheckReservations,
  normalizeCheckText,
} from './utils/post-dated-check-custody';
import {
  assertPostDatedCheckNumberReady,
  createPostDatedCheckDraftNumber,
  issuePostDatedCheckNumber,
  PostDatedCheckModuleCode as ModuleCode,
  updatePostDatedCheckDraftNumber,
} from './utils/post-dated-check-number';

const AuditEntityType = 'Post Dated Check';
const MaxTotalAmount = 35_000_000_000_000;

type DetailCreate = Prisma.PostDatedCheckDetailUncheckedCreateWithoutRegistryInput & { amount: Prisma.Decimal };
const registryInclude = { details: { orderBy: { lineNumber: 'asc' } } } satisfies Prisma.PostDatedCheckRegistryInclude;
type RegistryRow = Omit<Prisma.PostDatedCheckRegistryGetPayload<{ include: typeof registryInclude }>, 'attachments'> & { attachments?: Prisma.JsonValue };
type DetailRow = RegistryRow['details'][number];
const partySelect = {
  id: true,
  partyCodeNo: true,
  classification: true,
  partyName: true,
  tradeName: true,
  firstName: true,
  middleName: true,
  lastName: true,
  suffixName: true,
} satisfies Prisma.PartySelect;
type CustomerRow = Prisma.PartyGetPayload<{ select: typeof partySelect }>;

const StatusLabels: Record<PostDatedCheckStatus, PostDatedCheckStatusValue> = {
  DRAFT: 'Draft',
  FOR_APPROVAL: 'For Approval',
  POSTED: 'Posted',
  DISAPPROVED: 'Disapproved',
  CANCELLED: 'Cancelled',
};
const TypeLabels: Record<PostDatedCheckType, PostDatedCheckTypeValue> = { LODGMENT: 'Lodgment', RELEASE: 'Release' };

@Injectable()
export class PostDatedCheckService {
  constructor(
    private readonly provider: BooksPrismaService,
    private readonly core: CoreLookupService,
    @Optional() private readonly realtime?: RealtimeService,
  ) {}

  private get db() {
    return this.provider.persistence;
  }

  async list(user: AuthUser, branchUnitId: number) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    await this.assertBranch(user, companyId, branchUnitId);
    const rows = await this.db.postDatedCheckRegistry.findMany({
      where: { companyId, branchUnitId },
      include: registryInclude,
      omit: { attachments: true },
      orderBy: [{ registryDate: 'desc' }, { id: 'desc' }],
    });
    return { registries: await this.mapRows(rows), permissions: this.permissions(user, companyId) };
  }

  async monitoring(user: AuthUser, branchUnitId: number): Promise<PostDatedCheckMonitoringResponseDto> {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    await this.assertBranch(user, companyId, branchUnitId);
    const rows = await this.db.postDatedCheckDetail.findMany({
      where: {
        companyId,
        branchUnitId,
        registry: { companyId, branchUnitId, type: PostDatedCheckType.LODGMENT, status: PostDatedCheckStatus.POSTED },
      },
      include: {
        registry: { omit: { attachments: true } },
        releases: {
          where: { registry: { type: PostDatedCheckType.RELEASE, status: PostDatedCheckStatus.POSTED } },
          select: { registry: { select: { id: true, registryNo: true } } },
          take: 1,
        },
      },
      orderBy: [{ pdcDate: 'asc' }, { pdcNo: 'asc' }, { id: 'asc' }],
    });
    const userNames = await this.core.auditUserNames(rows.flatMap(({ registry }) => [registry.createdByUserId, registry.updatedByUserId]));
    return {
      checks: rows.map((row) => {
        const { registry } = row;
        const { id, pdcDate, pdcBank, pdcNo, referenceNo, amount } = this.mapDetail(row);
        const release = row.releases[0]?.registry;
        return {
          id,
          pdcDate,
          pdcBank,
          pdcNo,
          referenceNo,
          amount,
          partyCode: registry.partyCodeSnapshot,
          partyName: registry.partyNameSnapshot,
          lodgmentId: registry.id.toString(),
          lodgmentNo: registry.registryNo,
          releaseId: release?.id.toString() ?? null,
          releaseNo: release?.registryNo ?? null,
          ...this.mapAudit(registry, userNames),
        };
      }),
      permissions: this.permissions(user, companyId),
    };
  }

  async branchPermissions(user: AuthUser, branchUnitId: number) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    await this.assertBranch(user, companyId, branchUnitId);
    return this.permissions(user, companyId);
  }

  async parties(user: AuthUser, branchUnitId: number, type?: string) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    await this.assertBranch(user, companyId, branchUnitId);
    const active = this.activeCustomerWhere(companyId);
    const holdsChecks = {
      companyId,
      postDatedCheckRegistries: {
        some: {
          companyId,
          branchUnitId,
          type: PostDatedCheckType.LODGMENT,
          status: PostDatedCheckStatus.POSTED,
          details: { some: { activeCheckKey: { not: null } } },
        },
      },
    } satisfies Prisma.PartyWhereInput;
    const rows = await this.db.party.findMany({
      where: type === 'Release' ? { OR: [active, holdsChecks] } : active,
      select: partySelect,
      orderBy: { partyCodeNo: 'asc' },
    });
    return rows.map((row) => ({ id: row.id.toString(), partyCode: row.partyCodeNo, partyName: this.partyDisplayName(row) }));
  }

  async transactionNumber(user: AuthUser, branchUnitId: number) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    await this.assertBranch(user, companyId, branchUnitId);
    const context = { companyId, branchUnitId, moduleCode: ModuleCode };
    const references = this.core.numberingReferences();
    const { inputMode } = await resolveTransactionNumberSequenceForCompanyBranch(this.db, { ...context, createDefaultIfMissing: true }, references);
    const transactionNumber =
      inputMode === TransactionNumberInputMode.MANUAL ? '' : await suggestTemporaryTransactionNumberForCompanyBranch(this.db, context, references);
    return { inputMode, transactionNumber };
  }

  async availableChecks(user: AuthUser, branchUnitId: number, partyId: string, excludeRegistryId?: string) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    await this.assertBranch(user, companyId, branchUnitId);
    const rows = await this.db.postDatedCheckDetail.findMany({
      where: this.availableWhere(
        companyId,
        branchUnitId,
        parsePositiveBigIntId(partyId),
        excludeRegistryId ? parsePositiveBigIntId(excludeRegistryId) : undefined,
      ),
      orderBy: [{ pdcDate: 'asc' }, { id: 'asc' }],
    });
    return rows.map((row) => ({ ...this.mapDetail(row), sourceDetailId: row.id.toString() }));
  }

  async one(user: AuthUser, id: string) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    return this.mapRow(await this.findAccessible(user, companyId, id, true));
  }

  async getApprovalHistory(user: AuthUser, id: string) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    const row = await this.findAccessible(user, companyId, id);
    const approval = await this.db.approvalTransaction.findFirst({
      where: { companyId, moduleScope: ModuleCode, referenceNo: `${ModuleCode}-${row.id}` },
      include: { approvers: { orderBy: { sequence: 'asc' } } },
    });
    const names = await this.core.auditUserNames(approval?.approvers.map((item) => item.userId) ?? []);
    return {
      history: {
        createdAt: row.createdAt.toISOString(),
        submittedAt: row.submittedAt?.toISOString() ?? null,
        status: row.status,
        postedAt: row.postedAt?.toISOString() ?? null,
        disapprovedAt: row.disapprovedAt?.toISOString() ?? null,
        approvers:
          approval?.approvers.map((item) => ({
            name: names.get(item.userId) ?? 'System',
            sequence: item.sequence,
            status: item.status,
            approvedAt: item.approvedAt?.toISOString() ?? null,
            remarks: item.remarks,
          })) ?? [],
      },
    };
  }

  async getAuditTrail(user: AuthUser, id: string) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    const row = await this.findAccessible(user, companyId, id);
    const events = await this.core.findManyAuditLogs({
      where: { companyId, entityType: AuditEntityType, entityId: row.id.toString() },
      include: { actorUser: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return {
      events: events.map((event) => ({
        action: event.action,
        description:
          event.metadata &&
          typeof event.metadata === 'object' &&
          !Array.isArray(event.metadata) &&
          'description' in event.metadata &&
          typeof event.metadata.description === 'string'
            ? event.metadata.description
            : event.action,
        actorName: event.actorUser?.name ?? 'System',
        timestamp: event.createdAt.toISOString(),
      })),
    };
  }

  async create(user: AuthUser, dto: CreatePostDatedCheckDto) {
    const companyId = await this.authorize(user, PermissionAction.CREATE);
    const { branchUnitId } = dto;
    await this.assertBranch(user, companyId, branchUnitId);
    const registryDate = this.parseDate(dto.registryDate, 'registry date');

    const result = await this.withConflicts(() =>
      this.db.$transaction(async (tx) => {
        const customer = await this.findCustomer(tx, companyId, parsePositiveBigIntId(dto.partyId), dto.type === 'Release');
        const details = await this.buildDetails(tx, companyId, branchUnitId, customer.id, dto);
        const numbers = await createPostDatedCheckDraftNumber(
          tx,
          { companyId, branchUnitId, requestedNumber: dto.registryNo },
          this.core.numberingReferences(),
        );
        return tx.postDatedCheckRegistry.create({
          data: {
            companyId,
            branchUnitId,
            ...numbers,
            ...this.headerData(dto, registryDate, customer, details),
            createdByUserId: user.id,
            details: { create: details },
          },
          include: registryInclude,
        });
      }),
    );
    await this.recordAudit(user, companyId, result, 'CREATE', 'was created as a draft.');
    return this.mapRow(result);
  }

  async update(user: AuthUser, id: string, dto: UpdatePostDatedCheckDto) {
    const companyId = await this.authorize(user, PermissionAction.UPDATE);
    const registryId = parsePositiveBigIntId(id);
    const registryDate = this.parseDate(dto.registryDate, 'registry date');

    const result = await this.withConflicts(() =>
      this.db.$transaction(async (tx) => {
        const draft = await this.claimDraft(tx, user, companyId, registryId, 'edited');
        const { branchUnitId } = draft;
        if (dto.branchUnitId !== undefined && dto.branchUnitId !== branchUnitId)
          throw new BadRequestException('The branch of a saved registry cannot be changed.');
        const customer = await this.findCustomer(tx, companyId, parsePositiveBigIntId(dto.partyId), dto.type === 'Release');
        await tx.postDatedCheckDetail.deleteMany({ where: { registryId, companyId } });
        const details = await this.buildDetails(tx, companyId, branchUnitId, customer.id, dto);
        const registryNo = await updatePostDatedCheckDraftNumber(tx, draft, dto.registryNo, this.core.numberingReferences());
        return tx.postDatedCheckRegistry.update({
          where: { id: registryId },
          data: { registryNo, ...this.headerData(dto, registryDate, customer, details), updatedByUserId: user.id, details: { create: details } },
          include: registryInclude,
        });
      }),
    );
    await this.recordAudit(user, companyId, result, 'UPDATE', 'draft was updated.');
    return this.mapRow(result);
  }

  async submit(user: AuthUser, id: string) {
    const companyId = await this.authorize(user, PermissionAction.UPDATE);
    const registryId = parsePositiveBigIntId(id);
    const result = await this.withConflicts(() =>
      this.db.$transaction(async (tx) => {
        const draft = await this.claimDraft(tx, user, companyId, registryId, 'submitted');
        const { partyId, type } = draft;
        await this.findCustomer(tx, companyId, partyId, type === PostDatedCheckType.RELEASE);
        await assertPostDatedCheckReady(tx, companyId, registryId, PostDatedCheckStatus.DRAFT);
        const { totalAmount } = await tx.postDatedCheckRegistry.findUniqueOrThrow({ where: { id: registryId }, select: { totalAmount: true } });
        const { path } = await resolveSubmissionApproval(tx, companyId, ModuleCode, totalAmount);
        if (path.length) await assertPostDatedCheckNumberReady(tx, draft, this.core.numberingReferences());
        const now = new Date();
        const submitted = { submittedAt: now, submittedByUserId: user.id };
        const row = await tx.postDatedCheckRegistry.update({
          where: { id: registryId },
          data: path.length
            ? { ...submitted, status: PostDatedCheckStatus.FOR_APPROVAL }
            : {
                ...submitted,
                registryNo: await issuePostDatedCheckNumber(tx, companyId, registryId, this.core.numberingReferences()),
                status: PostDatedCheckStatus.POSTED,
                postedAt: now,
                postedByUserId: user.id,
              },
          include: registryInclude,
        });
        if (!path.length) await endReleasedCheckCustody(tx, companyId, registryId);
        return row;
      }),
    );
    this.realtime?.signalApprovalSubmitted(companyId, ModuleCode, result.status);
    if (result.status === PostDatedCheckStatus.FOR_APPROVAL) await this.recordAudit(user, companyId, result, 'SUBMIT', 'was submitted for approval.');
    else await this.recordAudit(user, companyId, result, 'POST', 'was posted.');
    return this.mapRow(result);
  }

  async cancel(user: AuthUser, id: string) {
    const companyId = await this.authorize(user, PermissionAction.CANCEL);
    const registryId = parsePositiveBigIntId(id);
    const result = await this.withConflicts(() =>
      this.db.$transaction(async (tx) => {
        await this.claimDraft(tx, user, companyId, registryId, 'cancelled');
        await freePostDatedCheckReservations(tx, companyId, registryId);
        return tx.postDatedCheckRegistry.update({
          where: { id: registryId },
          data: { status: PostDatedCheckStatus.CANCELLED, cancelledAt: new Date(), cancelledByUserId: user.id },
          include: registryInclude,
        });
      }),
    );
    await this.recordAudit(user, companyId, result, 'CANCEL', 'was cancelled.');
    return this.mapRow(result);
  }

  private async claimDraft(tx: Prisma.TransactionClient, user: AuthUser, companyId: number, registryId: bigint, action: string) {
    const row = await tx.postDatedCheckRegistry.findFirst({ where: { id: registryId, companyId }, select: { branchUnitId: true, status: true } });
    if (!row) throw new NotFoundException('Post Dated Check not found.');
    assertPostDatedCheckBranchAccess(user, companyId, row.branchUnitId);
    if (row.status !== PostDatedCheckStatus.DRAFT) throw new BadRequestException(`Only a draft registry can be ${action}.`);
    const claimed = await tx.postDatedCheckRegistry.updateMany({
      where: { id: registryId, companyId, status: PostDatedCheckStatus.DRAFT },
      data: { updatedByUserId: user.id },
    });
    if (claimed.count !== 1) throw new ConflictException('Post Dated Check changed. Refresh and try again.');
    return tx.postDatedCheckRegistry.findUniqueOrThrow({
      where: { id: registryId },
      select: { id: true, companyId: true, branchUnitId: true, partyId: true, type: true, registryNo: true, temporaryId: true },
    });
  }

  private headerData(dto: SavePostDatedCheckDto, registryDate: Date, customer: CustomerRow, details: DetailCreate[]) {
    const totalAmount = details.reduce((sum, detail) => sum.plus(detail.amount), new Prisma.Decimal(0));
    if (totalAmount.greaterThan(MaxTotalAmount)) throw new BadRequestException('Registry total exceeds the supported amount.');
    return {
      registryDate,
      type: dto.type === 'Release' ? PostDatedCheckType.RELEASE : PostDatedCheckType.LODGMENT,
      partyId: customer.id,
      partyCodeSnapshot: customer.partyCodeNo,
      partyNameSnapshot: this.partyDisplayName(customer),
      remarks: dto.remarks?.trim() || null,
      attachments: dto.attachments as Prisma.InputJsonValue | undefined,
      totalAmount,
    };
  }

  private async buildDetails(tx: Prisma.TransactionClient, companyId: number, branchUnitId: number, partyId: bigint, dto: SavePostDatedCheckDto) {
    if (!dto.details.length) throw new BadRequestException('Add at least one check.');
    return dto.type === 'Release'
      ? this.buildReleaseDetails(tx, companyId, branchUnitId, partyId, dto.details)
      : this.buildLodgmentDetails(tx, companyId, branchUnitId, partyId, dto.details);
  }

  private async buildLodgmentDetails(
    tx: Prisma.TransactionClient,
    companyId: number,
    branchUnitId: number,
    partyId: bigint,
    lines: PostDatedCheckDetailInputDto[],
  ): Promise<DetailCreate[]> {
    const numbers = new Set<string>();
    const details = lines.map((line, index) => {
      const label = `Line ${index + 1}`;
      const pdcBank = line.pdcBank?.trim() ?? '';
      const pdcNo = line.pdcNo?.trim() ?? '';
      if (!pdcBank) throw new BadRequestException(`${label}: enter the issuing bank.`);
      if (!pdcNo) throw new BadRequestException(`${label}: enter the check number.`);
      const comparable = normalizeCheckText(pdcNo);
      if (numbers.has(comparable)) throw new BadRequestException(`${label}: check number ${pdcNo} is repeated in this registry.`);
      numbers.add(comparable);
      return {
        companyId,
        branchUnitId,
        lineNumber: index + 1,
        pdcDate: this.parseDate(line.pdcDate, `check date on line ${index + 1}`),
        pdcBank,
        pdcNo,
        referenceNo: line.referenceNo?.trim() || null,
        amount: this.parseAmount(line.amount, label),
        activeCheckKey: buildActiveCheckKey(partyId, pdcBank, pdcNo),
      };
    });
    const existing = await tx.postDatedCheckDetail.findFirst({
      where: { companyId, activeCheckKey: { in: details.map((detail) => detail.activeCheckKey) } },
      select: { pdcNo: true },
    });
    if (existing) throw new ConflictException(`Check ${existing.pdcNo} from this customer and bank is already in an active registry.`);
    return details;
  }

  private async buildReleaseDetails(
    tx: Prisma.TransactionClient,
    companyId: number,
    branchUnitId: number,
    partyId: bigint,
    lines: PostDatedCheckDetailInputDto[],
  ): Promise<DetailCreate[]> {
    const sourceIds = lines.map((line, index) => {
      if (!line.sourceDetailId) throw new BadRequestException(`Line ${index + 1}: select a lodged check to release.`);
      return parsePositiveBigIntId(line.sourceDetailId);
    });
    if (new Set(sourceIds).size !== sourceIds.length) throw new BadRequestException('A check can only appear once in a release.');
    const sources = await tx.postDatedCheckDetail.findMany({ where: { ...this.availableWhere(companyId, branchUnitId, partyId), id: { in: sourceIds } } });
    const sourceById = new Map(sources.map((source) => [source.id, source]));
    return sourceIds.map((sourceId, index) => {
      const source = sourceById.get(sourceId);
      if (!source) throw new ConflictException('A selected check is not available for release. Refresh and try again.');
      return {
        companyId,
        branchUnitId,
        lineNumber: index + 1,
        pdcDate: source.pdcDate,
        pdcBank: source.pdcBank,
        pdcNo: source.pdcNo,
        referenceNo: source.referenceNo,
        amount: source.amount,
        sourceDetailId: source.id,
        activeSourceDetailId: source.id,
      };
    });
  }

  private availableWhere(companyId: number, branchUnitId: number, partyId: bigint, excludeRegistryId?: bigint): Prisma.PostDatedCheckDetailWhereInput {
    return {
      companyId,
      branchUnitId,
      registry: { companyId, branchUnitId, partyId, type: PostDatedCheckType.LODGMENT, status: PostDatedCheckStatus.POSTED },
      releases: {
        none: {
          activeSourceDetailId: { not: null },
          ...(excludeRegistryId === undefined ? {} : { NOT: { registryId: excludeRegistryId, registry: { status: PostDatedCheckStatus.DRAFT } } }),
        },
      },
    };
  }

  private activeCustomerWhere(companyId: number) {
    return {
      companyId,
      deletedAt: null,
      pendingUserVerification: false,
      status: PartyStatus.ACTIVE,
      partyTypes: { has: PartyType.CUSTOMER },
    } satisfies Prisma.PartyWhereInput;
  }

  /** A release may go to a customer who is no longer active: the checks on hand still belong to them. */
  private async findCustomer(tx: Prisma.TransactionClient, companyId: number, partyId: bigint, isRelease: boolean) {
    const where = isRelease ? { companyId, id: partyId } : { ...this.activeCustomerWhere(companyId), id: partyId };
    const customer = await tx.party.findFirst({ where, select: partySelect });
    if (!customer) throw new BadRequestException(isRelease ? 'Select a customer.' : 'Select an active customer.');
    return customer;
  }

  private partyDisplayName(party: CustomerRow) {
    if (party.classification === PartyClassification.NON_INDIVIDUAL) return party.partyName?.trim() || party.tradeName?.trim() || party.partyCodeNo;
    const name = [party.firstName, party.middleName, party.lastName, party.suffixName]
      .map((part) => part?.trim() ?? '')
      .filter(Boolean)
      .join(' ');
    return name || party.partyCodeNo;
  }

  private parseDate(value: string | undefined, label: string) {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') ? new Date(`${value}T00:00:00.000Z`) : null;
    if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value)
      throw new BadRequestException(`Enter a valid ${label} (YYYY-MM-DD).`);
    return date;
  }

  private parseAmount(value: number | undefined, label: string) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) throw new BadRequestException(`${label}: enter an amount greater than zero.`);
    const amount = new Prisma.Decimal(value);
    if (amount.decimalPlaces() > 2) throw new BadRequestException(`${label}: amount can have at most two decimals.`);
    return amount;
  }

  private async withConflicts<T>(work: () => Promise<T>) {
    try {
      return await work();
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError)) throw error;
      if (error.code === 'P2034') throw new ConflictException('Another change was saved at the same time. Refresh and try again.');
      if (error.code !== 'P2002') throw error;
      const target = JSON.stringify(error.meta?.target ?? '');
      if (/active_?source/i.test(target)) throw new ConflictException('A selected check is already reserved by another release.');
      if (/active_?check/i.test(target)) throw new ConflictException('A check from this customer and bank is already in an active registry.');
      if (/registry_?no/i.test(target)) throw new ConflictException('Registry No. is already used. Refresh the preview or enter another number.');
      throw new ConflictException('Post Dated Check changed. Refresh and try again.');
    }
  }

  private async findAccessible(user: AuthUser, companyId: number, id: string, withAttachments = false) {
    const row = await this.db.postDatedCheckRegistry.findFirst({
      where: { id: parsePositiveBigIntId(id), companyId },
      include: registryInclude,
      omit: { attachments: !withAttachments },
    });
    if (!row) throw new NotFoundException('Post Dated Check not found.');
    assertPostDatedCheckBranchAccess(user, companyId, row.branchUnitId);
    return row;
  }

  private hasPermission(user: AuthUser, companyId: number, action: PermissionAction) {
    return hasReservedRoleAccess(user, companyId) || user.permissions.includes(`${ModuleCode}:${action}`);
  }

  private permissions(user: AuthUser, companyId: number): PostDatedCheckPermissionsResponseDto {
    return {
      canView: this.hasPermission(user, companyId, PermissionAction.VIEW),
      canCreate: this.hasPermission(user, companyId, PermissionAction.CREATE),
      canUpdate: this.hasPermission(user, companyId, PermissionAction.UPDATE),
      canCancel: this.hasPermission(user, companyId, PermissionAction.CANCEL),
      canExport: this.hasPermission(user, companyId, PermissionAction.EXPORT),
    };
  }

  private async authorize(user: AuthUser, action: PermissionAction) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    if (!this.hasPermission(user, companyId, action)) throw new ForbiddenException('You do not have permission to manage Post Dated Checks.');
    return companyId;
  }

  private async assertBranch(user: AuthUser, companyId: number, branchUnitId: number) {
    if (!Number.isSafeInteger(branchUnitId) || branchUnitId <= 0) throw new BadRequestException('Select a branch.');
    const branch = await this.core.findFirstCompanyUnit({ where: { id: branchUnitId, companyId, isActive: true }, select: { id: true } });
    if (!branch) throw new BadRequestException('Select an active company branch.');
    assertPostDatedCheckBranchAccess(user, companyId, branchUnitId);
  }

  private recordAudit(user: AuthUser, companyId: number, row: RegistryRow, action: string, event: string) {
    return this.core.createAuditLog({
      data: {
        actorUserId: user.id,
        companyId,
        action,
        entityType: AuditEntityType,
        entityId: row.id.toString(),
        metadata: { description: `${AuditEntityType} ${row.registryNo} ${event}`, module: AuditEntityType, referenceNo: row.registryNo },
      },
    });
  }

  private async mapRows(rows: RegistryRow[]) {
    const userNames = await this.core.auditUserNames(rows.flatMap((row) => [row.createdByUserId, row.updatedByUserId]));
    return rows.map((row) => this.map(row, userNames));
  }

  private async mapRow(row: RegistryRow) {
    return (await this.mapRows([row]))[0];
  }

  private map(row: RegistryRow, userNames: Map<number, string>): PostDatedCheckResponseDto {
    return {
      id: row.id.toString(),
      branchUnitId: row.branchUnitId,
      registryNo: row.registryNo,
      registryDate: row.registryDate.toISOString().slice(0, 10),
      partyId: row.partyId.toString(),
      partyCode: row.partyCodeSnapshot,
      partyName: row.partyNameSnapshot,
      type: TypeLabels[row.type],
      remarks: row.remarks ?? '',
      attachments: row.attachments as Record<string, unknown>[] | undefined,
      totalAmount: Number(row.totalAmount),
      status: StatusLabels[row.status],
      details: row.details.map((detail) => this.mapDetail(detail)),
      ...this.mapAudit(row, userNames),
    };
  }

  private mapAudit(row: Pick<RegistryRow, 'createdByUserId' | 'createdAt' | 'updatedByUserId' | 'updatedAt'>, userNames: Map<number, string>) {
    return {
      createdBy: row.createdByUserId === null ? SystemGeneratedAuditLabel : (userNames.get(row.createdByUserId) ?? null),
      createdAt: row.createdAt.toISOString(),
      updatedBy: (row.updatedByUserId && userNames.get(row.updatedByUserId)) || null,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private mapDetail(detail: DetailRow): PostDatedCheckDetailResponseDto {
    return {
      id: detail.id.toString(),
      lineNumber: detail.lineNumber,
      pdcDate: detail.pdcDate.toISOString().slice(0, 10),
      pdcBank: detail.pdcBank,
      pdcNo: detail.pdcNo,
      referenceNo: detail.referenceNo ?? '',
      amount: Number(detail.amount),
      sourceDetailId: detail.sourceDetailId?.toString() ?? null,
    };
  }
}
