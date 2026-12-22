import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { isPrismaForeignKeyError } from '../../../common/utils/prisma-error.util';
import {
  ChartAccountStatus,
  Party,
  PartyStatus,
  Prisma,
  PurchaseOrderStatus,
  PurchaseRequestStatus,
  ResponsibilityCenterStatus,
  ProjectMaintenance,
  ProjectMaintenanceStatus,
} from '#gr8neo/prisma/books';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { parsePositiveBigIntId, parseOptionalPositiveBigIntId } from '../../../common/utils/id.util';
import { cleanCurrencyCode, cleanOptional } from '../../../common/utils/string-normalization.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { generateTemporaryTransactionNumberForCompanyBranch } from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { EmployeePartyLookupService } from '../../parties/lookups/employee-party-lookup.service';
import { PurchaseRequestSettingsService } from './settings/purchase-request-settings.service';
import { CreatePurchaseRequestDto } from './dto/create-purchase-request.dto';
import { GetPurchaseRequestListQueryDto } from './dto/get-purchase-request-list-query.dto';
import { PurchaseRequestItemDto } from './dto/purchase-request-item.dto';
import { UpdatePurchaseRequestDto } from './dto/update-purchase-request.dto';
import { UpdatePurchaseRequestStatusDto } from './dto/update-purchase-request-status.dto';

const DefaultPurchaseRequestTypes = ['Goods', 'Services', 'Assets', 'Goods & Services'];

type PurchaseRequestRequestor = {
  requestorPartyId: bigint | null;
  requestorCodeSnapshot: string | null;
  requestorNameSnapshot: string | null;
};

type RequestorPartyNameFields = Pick<Party, 'partyCodeNo' | 'partyName' | 'firstName' | 'middleName' | 'lastName' | 'suffixName'>;

function getRequestorPartyName(party: RequestorPartyNameFields) {
  return party.partyName?.trim() || [party.firstName, party.middleName, party.lastName, party.suffixName].filter(Boolean).join(' ') || party.partyCodeNo;
}

export function reconcilePurchaseRequestEntryIds(
  existingEntries: Array<{ id: bigint; lineNo: number }>,
  requestedItems: Array<Pick<PurchaseRequestItemDto, 'id'>>,
) {
  const existingEntryIds = new Set(existingEntries.map((entry) => entry.id));
  const seenEntryIds = new Set<bigint>();
  const entryIds = requestedItems.map(({ id }) => {
    const entryId = parseOptionalPositiveBigIntId(id, 'entry id');
    if (!entryId) return null;
    if (!existingEntryIds.has(entryId)) {
      throw new BadRequestException('A purchase request entry does not belong to this request. Refresh the page and try again.');
    }
    if (seenEntryIds.has(entryId)) {
      throw new BadRequestException('A purchase request entry cannot be included more than once.');
    }

    seenEntryIds.add(entryId);
    return entryId;
  });

  return {
    entryIds,
    removedEntries: existingEntries.filter((entry) => !seenEntryIds.has(entry.id)),
  };
}

/**
 * PR No. to store when a request is saved again. A request that already has its final number
 * (assigned on approval) keeps it; only a request still on its temporary number gets the temporary number.
 */
export function resolvePurchaseRequestSavedTransNo(
  existing: { transNo: string; temporaryId: string | null },
  temporaryId: string | null,
  requestedTransNo: string,
) {
  const hasFinalNumber = existing.temporaryId ? existing.transNo !== existing.temporaryId : !/TMP-/i.test(existing.transNo);
  if (hasFinalNumber) return existing.transNo;
  return temporaryId ?? requestedTransNo;
}

@Injectable()
export class PurchaseRequestService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly employeeParties: EmployeePartyLookupService,
    private readonly purchaseRequestSettings: PurchaseRequestSettingsService,
  ) {}

  async findAll(user: AuthUser, query: GetPurchaseRequestListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const branchUnitId = query.branchUnitId ? await this.resolveBranchUnitId(companyId, query.branchUnitId) : undefined;
    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const requestorPartyId = parseOptionalPositiveBigIntId(query.requestorPartyId, 'requestorPartyId');
    const requestorSearch = query.requestor?.trim();
    const where: Prisma.PurchaseRequestWhereInput = {
      companyId,
      branchUnitId,
      deletedAt: null,
      ...(requestorPartyId ? { requestorPartyId } : {}),
      ...(requestorSearch
        ? {
            AND: [
              {
                OR: [
                  { requestorCodeSnapshot: { contains: requestorSearch, mode: 'insensitive' } },
                  { requestorNameSnapshot: { contains: requestorSearch, mode: 'insensitive' } },
                ],
              },
            ],
          }
        : {}),
      ...(query.search?.trim()
        ? {
            OR: [
              { transNo: { contains: query.search.trim(), mode: 'insensitive' } },
              { partyCodeSnapshot: { contains: query.search.trim(), mode: 'insensitive' } },
              { partyNameSnapshot: { contains: query.search.trim(), mode: 'insensitive' } },
              { requestorNameSnapshot: { contains: query.search.trim(), mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [records, total] = await Promise.all([
      this.prisma.purchaseRequest.findMany({
        where,
        include: this.include(),
        orderBy: [{ prDate: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.purchaseRequest.count({ where }),
    ]);

    const branchMap = await this.resolveBranchNames(records.map((record) => record.branchUnitId));

    return {
      // Keep base64 attachment contents out of paged list responses. The detail
      // endpoint returns full contents when a user opens a specific request.
      purchaseRequests: records.map((record) => this.map(record, branchMap.get(record.branchUnitId), false)),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const record = await this.findRecordOrThrow(companyId, parsePositiveBigIntId(id));
    const branchName = await this.resolveBranchName(record.branchUnitId);

    return { purchaseRequest: this.map(record, branchName) };
  }

  async getApprovalHistory(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const record = await this.findRecordOrThrow(companyId, parsePositiveBigIntId(id));
    const approvalWhere = { companyId, moduleScope: 'PR' };
    const approval =
      (await this.prisma.approvalTransaction.findFirst({
        where: { ...approvalWhere, referenceNo: 'PR-' + record.id.toString() },
        include: { approvers: { orderBy: { sequence: 'asc' } } },
      })) ??
      (await this.prisma.approvalTransaction.findFirst({
        where: { ...approvalWhere, referenceNo: record.transNo },
        include: { approvers: { orderBy: { sequence: 'asc' } } },
      }));

    const approverUserIds = approval?.approvers.map((a) => a.userId).filter((uid): uid is number => typeof uid === 'number') ?? [];
    const userMap = await this.core.auditUserNames(approverUserIds);

    return {
      history: {
        createdAt: record.createdAt.toISOString(),
        submittedAt:
          approval?.createdAt.toISOString() ??
          (record.status === PurchaseRequestStatus.DRAFT ? null : (record.updatedAt?.toISOString() ?? record.createdAt.toISOString())),
        status: record.status,
        postedAt: record.postedAt?.toISOString() ?? null,
        disapprovedAt: record.disapprovedAt?.toISOString() ?? null,
        approvers:
          approval?.approvers.map((approver) => ({
            name: (approver.userId ? userMap.get(approver.userId) : null) ?? 'Unknown user',
            sequence: approver.sequence,
            status: approver.status,
            approvedAt: approver.approvedAt?.toISOString() ?? null,
            remarks: approver.remarks,
          })) ?? [],
      },
    };
  }

  async getRequestorContext(user: AuthUser, requestedBranchUnitId?: number) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const branchUnitId = await this.resolveBranchUnitId(companyId, requestedBranchUnitId);
    const [settings, defaultRequestor] = await Promise.all([
      this.purchaseRequestSettings.getPurchaseRequestSettings(companyId, branchUnitId),
      this.resolveDefaultRequestor(user, companyId),
    ]);

    return {
      allowRequestorOverride: settings.allowRequestorOverride,
      defaultRequestor: {
        partyId: defaultRequestor.requestorPartyId?.toString() ?? null,
        partyCode: defaultRequestor.requestorCodeSnapshot,
        partyName: defaultRequestor.requestorNameSnapshot,
      },
    };
  }

  async findPurchaseTypes(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    return {
      purchaseTypes: DefaultPurchaseRequestTypes.map((name) => ({
        id: name.toUpperCase(),
        code: name.toUpperCase(),
        name,
        status: 'ACTIVE',
      })),
    };
  }

  async create(user: AuthUser, dto: CreatePurchaseRequestDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const references = await this.resolveReferences(companyId, dto);
    const requestor = await this.resolveRequestor(user, companyId, branchUnitId, dto.requestorPartyId);
    const status = dto.saveAsDraft ? PurchaseRequestStatus.DRAFT : this.resolveApprovalAwareSubmissionStatus();
    const temporaryId = await generateTemporaryTransactionNumberForCompanyBranch(
      this.prisma,
      { branchUnitId, companyId, moduleCode: 'PR' },
      this.core.numberingReferences(),
    );

    await this.ensureTransactionNoAvailable(companyId, branchUnitId, dto.transNo);

    const record = await this.prisma.$transaction(async (tx) => {
      const created = await tx.purchaseRequest.create({
        data: {
          ...this.buildHeaderData(companyId, branchUnitId, { ...dto, transNo: temporaryId ?? dto.transNo }, references, user.id, status, temporaryId),
          ...requestor,
          attachments: (dto.attachments ?? []) as Prisma.InputJsonValue,
          entries: {
            create: await this.buildItemData(companyId, branchUnitId, dto.items, references.purchaseType, dto.saveAsDraft === true, dto.vatInclusive === true),
          },
        },
        include: this.include(),
      });

      await this.writeAuditEvent(
        user,
        companyId,
        created.id,
        created.transNo,
        'CREATE',
        `Purchase Request ${created.transNo} was created${dto.saveAsDraft ? ' as a draft' : ' and submitted'}.`,
        { status: created.status },
      );
      return created;
    });

    const branchName = await this.resolveBranchName(record.branchUnitId);
    return { purchaseRequest: this.map(record, branchName) };
  }

  async update(user: AuthUser, id: string, dto: UpdatePurchaseRequestDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const recordId = parsePositiveBigIntId(id);
    const existing = await this.findRecordOrThrow(companyId, recordId);
    await this.assertPurchaseRequestEditable(existing);
    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId ?? existing.branchUnitId);
    const merged: CreatePurchaseRequestDto = {
      branchUnitId,
      transNo: dto.transNo ?? existing.transNo,
      prDate: dto.prDate ?? existing.prDate.toISOString(),
      partyId: dto.partyId ?? existing.partyId.toString(),
      partyCode: dto.partyCode ?? existing.partyCodeSnapshot,
      partyName: dto.partyName ?? existing.partyNameSnapshot,
      purchaseType: dto.purchaseType ?? existing.purchaseType,
      vendorAddress: dto.vendorAddress ?? existing.vendorAddress,
      deliveryAddress: dto.deliveryAddress !== undefined ? dto.deliveryAddress : existing.deliveryAddress,
      deliveryLocation: dto.deliveryLocation !== undefined ? dto.deliveryLocation : existing.deliveryLocation,
      partialDelivery: dto.partialDelivery ?? existing.partialDelivery,
      vatInclusive: dto.vatInclusive ?? existing.vatInclusive,
      projectResponsibilityCenterId: dto.projectResponsibilityCenterId ?? existing.projectId?.toString() ?? null,
      projectCode: dto.projectCode ?? existing.projectCodeSnapshot,
      projectName: dto.projectName ?? existing.projectNameSnapshot,
      currency: dto.currency ?? existing.currencyCode,
      exchangeRate: dto.exchangeRate ?? Number(existing.exchangeRate),
      forDepartment: dto.forDepartment ?? existing.forDepartment,
      bomNo: dto.bomNo ?? existing.bomNo,
      remarks: dto.remarks ?? existing.remarks,
      attachments: dto.attachments ?? getPurchaseRequestAttachments(existing.attachments),
      items:
        dto.items ??
        existing.entries.map((item) => ({
          id: item.id.toString(),
          itemId: item.itemId,
          serviceMaintenanceId: item.serviceMaintenanceId?.toString(),
          itemCode: item.itemCode,
          barcode: item.barcode,
          description: item.description,
          uom: item.uom,
          qty: Number(item.qty),
          lotNo: item.lotNo,
          cost: Number(item.cost),
          responsibilityCenterId: item.responsibilityCenterId?.toString(),
          responsibilityCenter: item.responsibilityCenterName,
        })),
    };
    const references = await this.resolveReferences(companyId, merged);
    const requestor = await this.resolveRequestor(user, companyId, branchUnitId, dto.requestorPartyId, existing);
    const status = dto.saveAsDraft ? PurchaseRequestStatus.DRAFT : this.resolveApprovalAwareSubmissionStatus();
    const temporaryId =
      existing.temporaryId ??
      (await generateTemporaryTransactionNumberForCompanyBranch(this.prisma, { branchUnitId, companyId, moduleCode: 'PR' }, this.core.numberingReferences()));
    const savedTransNo = resolvePurchaseRequestSavedTransNo(existing, temporaryId, merged.transNo);

    if (merged.transNo !== existing.transNo || branchUnitId !== existing.branchUnitId) {
      await this.ensureTransactionNoAvailable(companyId, branchUnitId, merged.transNo, recordId);
    }

    const itemData = await this.buildItemData(
      companyId,
      branchUnitId,
      merged.items,
      references.purchaseType,
      dto.saveAsDraft === true,
      merged.vatInclusive === true,
    );
    const { entryIds, removedEntries } = reconcilePurchaseRequestEntryIds(existing.entries, merged.items);
    const entriesToSave = itemData.map((data, index) => ({
      entryId: entryIds[index] ?? null,
      data,
    }));

    const updated = await this.prisma.$transaction(async (tx) => {
      const removedEntryIds = removedEntries.map((entry) => entry.id);
      if (removedEntryIds.length > 0) {
        const linkedOrderEntries = await tx.purchaseOrderEntry.findMany({
          where: { purchaseRequestEntryId: { in: removedEntryIds } },
          select: { purchaseRequestEntryId: true, purchaseOrder: { select: { transNo: true } } },
        });

        if (linkedOrderEntries.length > 0) {
          const linkedEntryId = linkedOrderEntries[0]?.purchaseRequestEntryId;
          const linkedEntry = removedEntries.find((entry) => entry.id === linkedEntryId);
          const orderNumbers = [...new Set(linkedOrderEntries.map((entry) => entry.purchaseOrder.transNo))];
          throw new BadRequestException(
            `Cannot remove Purchase Request line ${linkedEntry?.lineNo ?? ''} because it is referenced by Purchase Order ${orderNumbers.join(', ')}.`,
          );
        }

        await tx.purchaseRequestEntry.deleteMany({ where: { purchaseRequestId: recordId, id: { in: removedEntryIds } } });
      }

      const retainedEntryIds = entriesToSave.flatMap((entry) => (entry.entryId === null ? [] : [entry.entryId]));
      if (retainedEntryIds.length > 0) {
        const lineNoOffset = existing.entries.reduce((maximum, entry) => Math.max(maximum, entry.lineNo), 0) + entriesToSave.length + 1;
        await tx.purchaseRequestEntry.updateMany({
          where: { purchaseRequestId: recordId, id: { in: retainedEntryIds } },
          data: { lineNo: { increment: lineNoOffset } },
        });
      }

      for (const [index, entry] of entriesToSave.entries()) {
        const data = { ...entry.data, lineNo: index + 1 };
        if (entry.entryId !== null) {
          await tx.purchaseRequestEntry.update({ where: { id: entry.entryId }, data });
        } else {
          await tx.purchaseRequestEntry.create({ data: { ...data, purchaseRequestId: recordId } });
        }
      }

      const saved = await tx.purchaseRequest.update({
        where: { id: recordId },
        data: {
          ...this.buildHeaderData(companyId, branchUnitId, { ...merged, transNo: savedTransNo }, references, user.id, status, temporaryId),
          ...requestor,
          attachments: (merged.attachments ?? []) as Prisma.InputJsonValue,
        },
        include: this.include(),
      });

      await this.writeAuditEvent(user, companyId, saved.id, saved.transNo, 'UPDATE', `Purchase Request ${saved.transNo} was saved.`, {
        fromStatus: existing.status,
        saveAsDraft: dto.saveAsDraft === true,
        status: saved.status,
      });
      return saved;
    });

    const branchName = await this.resolveBranchName(updated.branchUnitId);
    return { purchaseRequest: this.map(updated, branchName) };
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdatePurchaseRequestStatusDto) {
    if (dto.status === PurchaseRequestStatus.RETURNED_FOR_REVISION) {
      throw new BadRequestException('Purchase requests can only be returned for revision through the approval workflow.');
    }

    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const record = await this.findRecordOrThrow(companyId, parsePositiveBigIntId(id));
    const now = new Date();
    const userId = user.id;

    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.purchaseRequest.update({
        where: { id: record.id },
        data: {
          status: dto.status,
          updatedByUserId: userId,
          updatedAt: now,
          ...(dto.status === PurchaseRequestStatus.POSTED ? { postedByUserId: userId, postedAt: now } : {}),
          ...(dto.status === PurchaseRequestStatus.DISAPPROVED ? { disapprovedByUserId: userId, disapprovedAt: now } : {}),
          ...(dto.status === PurchaseRequestStatus.CANCELLED ? { cancelledByUserId: userId, cancelledAt: now } : {}),
        },
        include: this.include(),
      });

      await this.writeAuditEvent(
        user,
        companyId,
        saved.id,
        saved.transNo,
        'STATUS_CHANGE',
        `Purchase Request ${saved.transNo} status changed from ${record.status} to ${saved.status}.`,
        { fromStatus: record.status, status: saved.status },
      );
      return saved;
    });

    const branchName = await this.resolveBranchName(updated.branchUnitId);
    return { purchaseRequest: this.map(updated, branchName) };
  }

  async deleteDraft(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const recordId = parsePositiveBigIntId(id);
    const existing = await this.findRecordOrThrow(companyId, recordId);

    if (existing.status !== PurchaseRequestStatus.DRAFT) {
      throw new BadRequestException('Only draft purchase requests can be discarded.');
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        const deleted = await tx.purchaseRequest.deleteMany({
          where: { id: recordId, companyId, status: PurchaseRequestStatus.DRAFT, deletedAt: null },
        });

        if (deleted.count === 0) {
          throw new BadRequestException('This purchase request is no longer a draft. Refresh and try again.');
        }
        await this.writeAuditEvent(user, companyId, existing.id, existing.transNo, 'DELETE', `Draft Purchase Request ${existing.transNo} was deleted.`, {
          status: existing.status,
        });
      });
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      if (isPrismaForeignKeyError(error)) {
        throw new ConflictException('This purchase request is already linked to another transaction and cannot be deleted.');
      }
      throw error;
    }

    return { message: 'Draft purchase request deleted.' };
  }

  async recordView(user: AuthUser, id: string, mode?: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const record = await this.findRecordOrThrow(companyId, parsePositiveBigIntId(id));
    await this.writeAuditEvent(
      user,
      companyId,
      record.id,
      record.transNo,
      'VIEW',
      `Purchase Request ${record.transNo} was ${mode === 'edit' ? 'opened for editing' : 'viewed'}.`,
      { mode: mode === 'edit' ? 'edit' : 'view', status: record.status },
    );

    return { message: 'Purchase request view recorded.' };
  }

  async getAuditTrail(user: AuthUser, id: string, includeAll = false) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const recordId = parsePositiveBigIntId(id);
    await this.findRecordOrThrow(companyId, recordId);
    const where = { companyId, entityType: 'PurchaseRequest', entityId: recordId.toString() };
    const [events, total] = await Promise.all([
      this.core.findManyAuditLogs({
        where,
        orderBy: { createdAt: 'desc' },
        ...(includeAll ? {} : { take: 6 }),
      }),
      this.core.countAuditLog({ where }),
    ]);

    const actorUserIds = events.map((e) => e.actorUserId).filter((id): id is number => typeof id === 'number');
    const userMap = await this.core.auditUserNames(actorUserIds);

    return {
      events: events.map((event) => {
        const metadata =
          event.metadata && typeof event.metadata === 'object' && !Array.isArray(event.metadata) ? (event.metadata as Record<string, unknown>) : {};
        const description = 'description' in metadata && typeof metadata.description === 'string' ? metadata.description : event.action;

        return {
          id: event.id.toString(),
          action: event.action,
          actorName: (event.actorUserId ? userMap.get(event.actorUserId) : null) ?? 'Unknown user',
          description,
          createdAt: event.createdAt.toISOString(),
        };
      }),
      total,
    };
  }

  private async writeAuditEvent(
    user: AuthUser,
    companyId: number,
    recordId: bigint,
    transNo: string,
    action: string,
    description: string,
    details: Record<string, string | number | boolean | null>,
  ) {
    await this.core.createAuditLog({
      data: {
        actorUserId: user.id,
        companyId,
        action,
        entityType: 'PurchaseRequest',
        entityId: recordId.toString(),
        metadata: { description, module: 'Purchase Request', referenceNo: transNo, ...details },
      },
    });
  }

  private async resolveReferences(companyId: number, dto: CreatePurchaseRequestDto) {
    const purchaseType = this.resolvePurchaseType(companyId, dto);
    const [party, project] = await Promise.all([this.resolveParty(companyId, dto), this.resolveProject(companyId, dto)]);

    return { party, purchaseType, project };
  }

  private async resolveParty(companyId: number, dto: CreatePurchaseRequestDto) {
    const partyId = parseOptionalPositiveBigIntId(dto.partyId, 'partyId');
    const party = await this.prisma.party.findFirst({
      where: {
        companyId,
        deletedAt: null,
        status: PartyStatus.ACTIVE,
        ...(partyId ? { id: partyId } : { partyCodeNo: dto.partyCode?.trim() }),
      },
    });

    if (!party) {
      throw new BadRequestException('Select a valid Party Name from maintenance.');
    }

    return party;
  }

  /**
   * The Requestor defaults to the signed-in user's employee record. Picking someone else
   * needs the Purchase Request "Allow Requestor override" module setting. A saved Requestor
   * is kept when an edit leaves it unchanged, even when another user saves the request.
   */
  private async resolveRequestor(
    user: AuthUser,
    companyId: number,
    branchUnitId: number,
    requestedPartyId: string | null | undefined,
    existing?: PurchaseRequestRequestor,
  ): Promise<PurchaseRequestRequestor> {
    const requestedId = parseOptionalPositiveBigIntId(requestedPartyId, 'requestorPartyId');
    if (existing && (requestedPartyId === undefined || (requestedId !== null && requestedId === existing.requestorPartyId))) {
      return {
        requestorPartyId: existing.requestorPartyId,
        requestorCodeSnapshot: existing.requestorCodeSnapshot,
        requestorNameSnapshot: existing.requestorNameSnapshot,
      };
    }

    const defaultRequestor = await this.resolveDefaultRequestor(user, companyId);
    if (!requestedId || requestedId === defaultRequestor.requestorPartyId) return defaultRequestor;

    const settings = await this.purchaseRequestSettings.getPurchaseRequestSettings(companyId, branchUnitId);
    if (!settings.allowRequestorOverride) {
      throw new ForbiddenException('You are not allowed to choose another Requestor for this Purchase Request.');
    }

    const party = await this.prisma.party.findFirst({
      where: { id: requestedId, companyId, deletedAt: null, status: PartyStatus.ACTIVE, partyTypes: { has: 'EMPLOYEE' } },
      select: { id: true, partyCodeNo: true, partyName: true, firstName: true, middleName: true, lastName: true, suffixName: true },
    });
    if (!party) throw new BadRequestException('Select an active employee as the Requestor.');

    return { requestorPartyId: party.id, requestorCodeSnapshot: party.partyCodeNo, requestorNameSnapshot: getRequestorPartyName(party) };
  }

  /** Signed-in user's employee record, or their user name when they have none. */
  private async resolveDefaultRequestor(user: AuthUser, companyId: number): Promise<PurchaseRequestRequestor> {
    const party = await this.employeeParties.findActiveEmployeeParty(companyId, user.id);
    if (party) {
      return { requestorPartyId: party.id, requestorCodeSnapshot: party.partyCodeNo, requestorNameSnapshot: getRequestorPartyName(party) };
    }

    const userName = (await this.core.auditUserNames([user.id])).get(user.id)?.trim() || null;
    return { requestorPartyId: null, requestorCodeSnapshot: null, requestorNameSnapshot: userName };
  }

  private resolvePurchaseType(companyId: number, dto: CreatePurchaseRequestDto) {
    void companyId;
    const purchaseType = DefaultPurchaseRequestTypes.find((type) => type.toLowerCase() === dto.purchaseType.trim().toLowerCase());
    if (!purchaseType) throw new BadRequestException('Purchase Type must be Goods, Services, Assets, or Goods & Services.');
    return purchaseType;
  }

  private async resolveProject(companyId: number, dto: CreatePurchaseRequestDto) {
    const projectId = parseOptionalPositiveBigIntId(dto.projectResponsibilityCenterId, 'projectResponsibilityCenterId');
    const projectCode = cleanOptional(dto.projectCode);
    const projectName = cleanOptional(dto.projectName);

    if (!projectId && !projectCode && !projectName) {
      return null;
    }

    const projectMatches: Prisma.ProjectMaintenanceWhereInput[] = [
      ...(projectCode ? [{ projectCode }] : []),
      ...(projectName ? [{ projectName: { equals: projectName, mode: Prisma.QueryMode.insensitive } }] : []),
    ];

    const project = await this.prisma.projectMaintenance.findFirst({
      where: {
        companyId,
        deletedAt: null,
        status: ProjectMaintenanceStatus.ACTIVE,
        ...(projectId
          ? { id: projectId }
          : {
              OR: projectMatches,
            }),
      },
    });

    if (!project) {
      throw new BadRequestException('Select a valid Project Name from project maintenance.');
    }

    return project;
  }

  private async buildItemData(
    companyId: number,
    branchUnitId: number,
    items: PurchaseRequestItemDto[],
    purchaseTypeName: string,
    allowIncomplete = false,
    vatInclusive = false,
  ) {
    const isServices = purchaseTypeName.trim().toLowerCase() === 'services';
    const isGoodsAndServices = purchaseTypeName.trim().toLowerCase() === 'goods & services';
    const resolvedItems = await Promise.all(
      items.map(async (item, index) => {
        const itemIsService =
          (isServices && (!allowIncomplete || Boolean(item.serviceMaintenanceId))) || (isGoodsAndServices && Boolean(item.serviceMaintenanceId));
        const [responsibilityCenter, serviceMaintenance] = await Promise.all([
          this.resolveItemResponsibilityCenter(companyId, item),
          itemIsService ? this.resolveServiceMaintenance(companyId, item) : Promise.resolve(null),
        ]);

        return {
          companyId,
          branchUnitId,
          lineNo: index + 1,
          itemId: itemIsService ? null : cleanOptional(item.itemId),
          serviceMaintenanceId: serviceMaintenance?.id ?? null,
          itemCode: cleanOptional(item.itemCode),
          barcode: itemIsService ? null : cleanOptional(item.barcode),
          description: item.description.trim(),
          uom: itemIsService ? null : cleanOptional(item.uom),
          qty: new Prisma.Decimal(item.qty),
          lotNo: cleanOptional(item.lotNo),
          cost: new Prisma.Decimal(item.cost ?? 0),
          vatInclusive,
          responsibilityCenterId: responsibilityCenter?.id ?? null,
          responsibilityCenterName: responsibilityCenter?.name ?? cleanOptional(item.responsibilityCenter),
        };
      }),
    );

    resolvedItems.forEach((item) => {
      if (!allowIncomplete && !item.description) {
        throw new BadRequestException('Each purchase request line needs a description.');
      }
      const isServiceLine = Boolean(item.serviceMaintenanceId);
      if (!allowIncomplete && !isServiceLine && !item.uom) {
        throw new BadRequestException('Goods purchase request lines need UOM.');
      }
    });

    return resolvedItems;
  }

  private async resolveServiceMaintenance(companyId: number, item: PurchaseRequestItemDto) {
    const id = parseOptionalPositiveBigIntId(item.serviceMaintenanceId, 'serviceMaintenanceId');

    if (!id) {
      throw new BadRequestException('Select a valid service from Service Maintenance.');
    }

    const service = await this.prisma.serviceMaintenance.findFirst({
      where: {
        id,
        companyId,
        deletedAt: null,
        status: ChartAccountStatus.ACTIVE,
      },
    });

    if (!service) {
      throw new BadRequestException('Select a valid service from Service Maintenance.');
    }

    return service;
  }

  private async resolveItemResponsibilityCenter(companyId: number, item: PurchaseRequestItemDto) {
    const id = parseOptionalPositiveBigIntId(item.responsibilityCenterId, 'responsibilityCenterId');
    const name = cleanOptional(item.responsibilityCenter);

    if (!id && !name) {
      return null;
    }

    const center = await this.prisma.responsibilityCenter.findFirst({
      where: {
        companyId,
        deletedAt: null,
        status: ResponsibilityCenterStatus.ACTIVE,
        ...(id ? { id } : { name: { equals: name ?? '', mode: 'insensitive' } }),
      },
    });

    if (!center) {
      throw new BadRequestException('Select a valid Responsibility Center from maintenance.');
    }

    return center;
  }

  private buildHeaderData(
    companyId: number,
    branchUnitId: number,
    dto: CreatePurchaseRequestDto,
    references: { party: Party; purchaseType: string; project: ProjectMaintenance | null },
    userId: number,
    status: PurchaseRequestStatus = PurchaseRequestStatus.DRAFT,
    temporaryId: string | null = null,
  ) {
    return {
      companyId,
      branchUnitId,
      partyId: references.party.id,
      projectId: references.project?.id ?? null,
      purchaseType: references.purchaseType,
      transNo: dto.transNo.trim(),
      prDate: new Date(dto.prDate),
      partyCodeSnapshot: references.party.partyCodeNo,
      partyNameSnapshot: this.getPartyName(references.party),
      vendorAddress: cleanOptional(dto.vendorAddress),
      deliveryAddress: cleanOptional(dto.deliveryAddress),
      deliveryLocation: cleanOptional(dto.deliveryLocation),
      partialDelivery: dto.partialDelivery ?? false,
      vatInclusive: dto.vatInclusive ?? false,
      projectCodeSnapshot: references.project?.projectCode ?? cleanOptional(dto.projectCode),
      projectNameSnapshot: references.project?.projectName ?? cleanOptional(dto.projectName),
      currencyCode: cleanCurrencyCode(dto.currency) ?? 'PHP',
      exchangeRate: new Prisma.Decimal(dto.exchangeRate ?? 1),
      forDepartment: cleanOptional(dto.forDepartment),
      bomNo: cleanOptional(dto.bomNo),
      remarks: cleanOptional(dto.remarks),
      status,
      temporaryId,
      ...(status === PurchaseRequestStatus.POSTED ? { postedByUserId: userId, postedAt: new Date() } : {}),
      updatedByUserId: userId,
      updatedAt: new Date(),
    };
  }

  private resolveApprovalAwareSubmissionStatus() {
    return PurchaseRequestStatus.FOR_APPROVAL;
  }

  private async resolveBranchNames(branchUnitIds: number[]) {
    const uniqueIds = [...new Set(branchUnitIds.filter((id): id is number => typeof id === 'number'))];
    if (uniqueIds.length === 0) {
      return new Map<number, string>();
    }
    const branches = await this.core.findManyCompanyUnits({
      where: { id: { in: uniqueIds } },
      select: { id: true, name: true },
    });
    return new Map(branches.map((b) => [b.id, b.name]));
  }

  private async resolveBranchName(branchUnitId: number) {
    const branch = await this.core.findFirstCompanyUnit({
      where: { id: branchUnitId },
      select: { name: true },
    });
    return branch?.name ?? 'Main Branch';
  }

  private async resolveBranchUnitId(companyId: number, branchUnitId?: number) {
    const branch = await this.core.findFirstCompanyUnit({
      where: {
        companyId,
        id: branchUnitId,
        isActive: true,
      },
      orderBy: { id: 'asc' },
    });

    if (!branch) {
      throw new BadRequestException('Select a valid branch for this purchase request.');
    }

    return branch.id;
  }

  private async ensureTransactionNoAvailable(companyId: number, branchUnitId: number, transNo: string, currentId?: bigint) {
    const existing = await this.prisma.purchaseRequest.findFirst({
      where: {
        companyId,
        branchUnitId,
        transNo: transNo.trim(),
        deletedAt: null,
        ...(currentId ? { NOT: { id: currentId } } : {}),
      },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException('Purchase request number already exists for this branch.');
    }
  }

  /** A request stays editable (even when Closed) until a Purchase Order copied from it is Closed. */
  private async assertPurchaseRequestEditable(existing: { id: bigint; status: PurchaseRequestStatus; transNo: string }) {
    const linkedOrder = await this.prisma.purchaseOrder.findFirst({
      where: {
        deletedAt: null,
        status: PurchaseOrderStatus.POSTED,
        OR: [{ purchaseRequestId: existing.id }, { entries: { some: { purchaseRequestEntry: { purchaseRequestId: existing.id } } } }],
      },
      select: { transNo: true },
    });
    if (linkedOrder) {
      throw new BadRequestException(`${existing.transNo} is already copied to Closed Purchase Order ${linkedOrder.transNo} and cannot be edited.`);
    }
  }

  private async findRecordOrThrow(companyId: number, id: bigint) {
    const record = await this.prisma.purchaseRequest.findFirst({
      where: { id, companyId, deletedAt: null },
      include: this.include(),
    });

    if (!record) {
      throw new NotFoundException('Purchase request not found.');
    }

    return record;
  }

  private include() {
    return {
      entries: {
        include: { responsibilityCenter: true },
        orderBy: { lineNo: 'asc' },
      },
      party: true,
      project: true,
    } satisfies Prisma.PurchaseRequestInclude;
  }

  private map(
    record: Prisma.PurchaseRequestGetPayload<{ include: ReturnType<PurchaseRequestService['include']> }>,
    branchName?: string,
    includeAttachmentContents = true,
  ) {
    return {
      id: record.id.toString(),
      branchUnitId: record.branchUnitId,
      branchName: branchName ?? 'Main Branch',
      transNo: record.transNo,
      temporaryId: record.temporaryId,
      prDate: record.prDate.toISOString(),
      partyId: record.partyId.toString(),
      partyCode: record.partyCodeSnapshot,
      partyName: record.partyNameSnapshot,
      purchaseType: record.purchaseType,
      vendorAddress: record.vendorAddress,
      deliveryAddress: record.deliveryAddress,
      deliveryLocation: record.deliveryLocation,
      requestorPartyId: record.requestorPartyId?.toString() ?? null,
      requestorCode: record.requestorCodeSnapshot,
      requestorName: record.requestorNameSnapshot,
      partialDelivery: record.partialDelivery,
      vatInclusive: record.vatInclusive,
      projectResponsibilityCenterId: record.projectId?.toString() ?? null,
      projectCode: record.projectCodeSnapshot,
      projectName: record.projectNameSnapshot,
      currency: record.currencyCode,
      exchangeRate: Number(record.exchangeRate),
      forDepartment: record.forDepartment,
      bomNo: record.bomNo,
      remarks: record.remarks,
      status: record.status,
      attachments: getPurchaseRequestAttachments(record.attachments, includeAttachmentContents),
      items: record.entries.map((item) => ({
        id: item.id.toString(),
        itemId: item.itemId,
        serviceMaintenanceId: item.serviceMaintenanceId?.toString() ?? null,
        itemCode: item.itemCode,
        barcode: item.barcode,
        description: item.description,
        uom: item.uom,
        qty: Number(item.qty),
        lotNo: item.lotNo,
        cost: Number(item.cost),
        vatInclusive: item.vatInclusive,
        responsibilityCenterId: item.responsibilityCenterId?.toString() ?? null,
        responsibilityCenter: item.responsibilityCenter?.name ?? item.responsibilityCenterName,
      })),
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt?.toISOString() ?? null,
    };
  }

  private getPartyName(party: Party) {
    return (
      party.partyName || party.tradeName || [party.firstName, party.middleName, party.lastName, party.suffixName].filter(Boolean).join(' ') || party.partyCodeNo
    );
  }
}

function getPurchaseRequestAttachments(value: Prisma.JsonValue, includeContents = true): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];

  const attachments = value.filter(
    (attachment): attachment is Prisma.JsonObject => typeof attachment === 'object' && attachment !== null && !Array.isArray(attachment),
  );
  if (includeContents) return attachments;

  return attachments.map((attachment) => {
    const metadata = { ...attachment };
    delete metadata.dataUrl;
    return metadata;
  });
}
