import { writeAuditEvent } from '../../../common/utils/audit-trail.util';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CompanyUnitType } from '#gr8neo/prisma/core';
import { ChartAccount, CreditDebitMemoKind, CreditMemo, CreditMemoStatus, Party, Prisma, ResponsibilityCenter } from '#gr8neo/prisma/books';
import { resolveActiveCreditDebitType } from '../../financial-setup/credit-debit-types/credit-debit-type-lookup';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';
import { resolveAuditUserNames } from '../../../common/utils/audit-user.util';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction, getModulePermissions } from '../../../common/utils/module-permissions.util';
import { cleanCurrencyCode, cleanOptional } from '../../../common/utils/string-normalization.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import {
  resolveTransactionNumberForCompanyBranch,
  suggestTransactionNumberForCompanyBranch,
} from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { CreateCreditMemoDto } from './dto/create-credit-memo.dto';
import { GetCreditMemoListQueryDto } from './dto/get-credit-memo-list-query.dto';
import { CreditMemoLineDto } from './dto/credit-memo-line.dto';
import { UpdateCreditMemoStatusDto } from './dto/update-credit-memo-status.dto';
import { UpdateCreditMemoDto } from './dto/update-credit-memo.dto';
import { mapCreditMemo, mapCreditMemoListItem } from './mappers/credit-memo.mapper';
import { CreditMemoAccountingService } from './services/credit-memo-accounting.service';
import type { CreditMemoJournalEntry, CreditMemoWithEntries } from './types/credit-memo-with-entries.type';
import { getCreditMemoTotals, roundCurrency } from './utils/credit-memo-totals.util';

// Posted is final: undoing a posted memo needs Void or Reverse (not built yet), never a plain status change.
const CreditMemoStatusTransitions: Record<CreditMemoStatus, readonly CreditMemoStatus[]> = {
  [CreditMemoStatus.DRAFT]: [CreditMemoStatus.FOR_APPROVAL, CreditMemoStatus.CANCELLED],
  [CreditMemoStatus.FOR_APPROVAL]: [CreditMemoStatus.DRAFT, CreditMemoStatus.POSTED, CreditMemoStatus.DISAPPROVED, CreditMemoStatus.CANCELLED],
  [CreditMemoStatus.DISAPPROVED]: [CreditMemoStatus.DRAFT, CreditMemoStatus.FOR_APPROVAL],
  // Uncancel returns the memo to Draft so it is submitted and approved again.
  [CreditMemoStatus.CANCELLED]: [CreditMemoStatus.DRAFT],
  [CreditMemoStatus.POSTED]: [],
};

const CreditMemoModuleCode = 'CM';
const CreditMemoReferenceType = 'CM';
const JournalEntryNumberAdvisoryLockNamespace = 7083;

type ResolvedLine = {
  account: ChartAccount;
  input: CreditMemoLineDto;
  party: Party | null;
  responsibilityCenter: ResponsibilityCenter | null;
};

@Injectable()
export class CreditMemoService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly companyCurrencyService: CompanyCurrencyService,
    private readonly accountingService: CreditMemoAccountingService,
  ) {}

  private recordFinancialAudit(
    tx: Prisma.TransactionClient,
    user: AuthUser,
    companyId: number,
    record: { id: bigint; transactionNo: string; status: string },
    action: string,
  ) {
    const auditClient = 'auditLog' in tx || 'createAuditLog' in tx ? tx : this.core;
    return writeAuditEvent(auditClient, {
      actorUserId: user.id,
      companyId,
      entityType: 'CreditMemo',
      entityId: record.id.toString(),
      action,
      module: 'Credit memo',
      referenceNo: record.transactionNo,
      description: `Credit memo ${record.transactionNo} ${action.toLowerCase()}.`,
      details: {
        status: record.status,
      },
    });
  }

  async findAll(user: AuthUser, query: GetCreditMemoListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, CreditMemoModuleCode, PermissionAction.VIEW, 'You do not have permission to view credit memos.');

    const branchUnitId = await this.resolveBranchUnitId(companyId, query.branchUnitId);
    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;

    const where: Prisma.CreditMemoWhereInput = {
      companyId,
      branchUnitId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.documentDateFrom || query.documentDateTo
        ? {
            documentDate: {
              ...(query.documentDateFrom ? { gte: new Date(query.documentDateFrom) } : {}),
              ...(query.documentDateTo ? { lte: new Date(query.documentDateTo) } : {}),
            },
          }
        : {}),
      ...(query.amountFrom || query.amountTo
        ? {
            totalAmount: {
              ...(query.amountFrom ? { gte: query.amountFrom } : {}),
              ...(query.amountTo ? { lte: query.amountTo } : {}),
            },
          }
        : {}),
      ...(query.search?.trim()
        ? {
            OR: [
              { transactionNo: { contains: query.search.trim(), mode: 'insensitive' } },
              { partyNameSnapshot: { contains: query.search.trim(), mode: 'insensitive' } },
              { remarks: { contains: query.search.trim(), mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const sortBy = query.sortBy ?? 'documentDate';
    const sortDirection: Prisma.SortOrder = query.sortDirection ?? 'desc';
    const orderBy: Prisma.CreditMemoOrderByWithRelationInput = { [sortBy]: sortDirection };

    const [totalRecords, items] = await Promise.all([
      this.prisma.creditMemo.count({ where }),
      this.prisma.creditMemo.findMany({
        where,
        include: {
          project: {
            select: { id: true, projectCode: true, projectName: true },
          },
        },
        orderBy: [orderBy, { id: 'desc' }],
        skip,
        take: limit,
      }),
    ]);

    return {
      items: items.map(mapCreditMemoListItem),
      meta: {
        page,
        limit,
        totalRecords,
        totalPages: Math.ceil(totalRecords / limit),
      },
      permissions: this.getPermissions(user, companyId),
    };
  }

  async findOne(user: AuthUser, id: string, branchUnitId?: number) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, CreditMemoModuleCode, PermissionAction.VIEW, 'You do not have permission to view credit memos.');

    const memoId = parsePositiveBigIntId(id, 'credit memo ID');
    const memo = await this.findMemoOrThrow(companyId, memoId, branchUnitId);
    const withEntries = (await this.attachJournalEntries([memo]))[0];

    return {
      memo: await this.mapMemoWithAuditUsers(withEntries),
      permissions: this.getPermissions(user, companyId),
    };
  }

  async suggestTransactionNumber(user: AuthUser, branchUnitId?: number) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const resolvedBranchUnitId = await this.resolveBranchUnitId(companyId, branchUnitId);

    return suggestTransactionNumberForCompanyBranch(
      this.prisma,
      {
        branchUnitId: resolvedBranchUnitId,
        companyId,
        moduleCode: CreditMemoModuleCode,
      },
      this.core.numberingReferences(),
    );
  }

  async create(user: AuthUser, dto: CreateCreditMemoDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, CreditMemoModuleCode, PermissionAction.CREATE, 'You do not have permission to create credit memos.');

    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const currencyCode = cleanCurrencyCode(dto.currencyCode) ?? (await this.companyCurrencyService.getBaseCurrencyCode(companyId));
    const exchangeRate = Number(dto.exchangeRate || 1);

    this.accountingService.validateSubmittedPayload({
      currencyCode,
      exchangeRate,
      lines: dto.lines,
    });

    const totals = getCreditMemoTotals(dto.lines);

    return await this.prisma.$transaction(async (tx) => {
      const lines = await this.resolveLines(tx, companyId, dto.lines);
      const party = await tx.party.findFirst({
        where: { companyId, partyCodeNo: dto.partyCode.trim(), deletedAt: null },
      });
      const rc = dto.rcCode
        ? await tx.responsibilityCenter.findFirst({
            where: { companyId, code: dto.rcCode.trim(), deletedAt: null },
          })
        : null;
      const project = dto.projectId
        ? await tx.projectMaintenance.findFirst({
            where: { companyId, id: parsePositiveBigIntId(String(dto.projectId), 'project ID'), deletedAt: null },
          })
        : null;

      const transactionNo = await this.resolveTransactionNumberForCreate(tx, {
        branchUnitId,
        companyId,
        requestedTransactionNo: dto.transactionNo,
      });

      const memoType = await resolveActiveCreditDebitType(tx, companyId, CreditDebitMemoKind.CREDIT, dto.creditDebitTypeId);
      const created = await tx.creditMemo.create({
        data: {
          branchUnitId,
          companyId,
          creditDebitTypeId: memoType.id,
          creditMemoType: memoType.name,
          currencyCode,
          documentDate: new Date(dto.documentDate),
          exchangeRate,
          partyCodeSnapshot: dto.partyCode.trim(),
          partyId: party?.id ?? null,
          partyNameSnapshot: dto.partyName.trim(),
          projectId: project?.id ?? null,
          rcCodeSnapshot: cleanOptional(dto.rcCode),
          rcNameSnapshot: cleanOptional(dto.rcName),
          remarks: cleanOptional(dto.remarks),
          responsibilityCenterId: rc?.id ?? null,
          status: CreditMemoStatus.FOR_APPROVAL,
          totalAmount: totals.debit,
          transactionNo,
          createdByUserId: user.id,
          submittedAt: new Date(),
          submittedByUserId: user.id,
        },
      });

      await this.replaceJournalEntries(tx, {
        branchUnitId,
        companyId,
        currencyCode,
        documentDate: new Date(dto.documentDate),
        exchangeRate,
        lines,
        memoId: created.id,
        remarks: cleanOptional(dto.remarks),
        status: CreditMemoStatus.FOR_APPROVAL,
        transactionNo,
      });

      await this.recordFinancialAudit(tx, user, companyId, created, 'CREATE');
      const memo = (await this.attachJournalEntries([created], tx))[0];
      return {
        message: 'Credit memo created successfully.',
        memo: await this.mapMemoWithAuditUsers(memo),
        permissions: this.getPermissions(user, companyId),
      };
    });
  }

  async update(user: AuthUser, id: string, dto: UpdateCreditMemoDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, CreditMemoModuleCode, PermissionAction.UPDATE, 'You do not have permission to update credit memos.');

    const memoId = parsePositiveBigIntId(id, 'credit memo ID');
    const existing = await this.findMemoOrThrow(companyId, memoId);

    if (existing.status === CreditMemoStatus.POSTED || existing.status === CreditMemoStatus.CANCELLED) {
      throw new BadRequestException(`Cannot update credit memo with status ${existing.status}.`);
    }

    const branchUnitId = dto.branchUnitId ? await this.resolveBranchUnitId(companyId, dto.branchUnitId) : existing.branchUnitId;
    const currencyCode = dto.currencyCode ? cleanCurrencyCode(dto.currencyCode)! : existing.currencyCode;
    const exchangeRate = dto.exchangeRate ? Number(dto.exchangeRate) : Number(existing.exchangeRate);
    const linesInput = dto.lines;

    if (linesInput) {
      this.accountingService.validateSubmittedPayload({
        currencyCode,
        exchangeRate,
        lines: linesInput,
      });
    }

    const totals = linesInput ? getCreditMemoTotals(linesInput) : { debit: Number(existing.totalAmount), credit: Number(existing.totalAmount) };

    const memo = await this.prisma.$transaction(async (tx) => {
      const party = dto.partyCode ? await tx.party.findFirst({ where: { companyId, partyCodeNo: dto.partyCode.trim(), deletedAt: null } }) : null;
      const rc = dto.rcCode ? await tx.responsibilityCenter.findFirst({ where: { companyId, code: dto.rcCode.trim(), deletedAt: null } }) : null;
      const shouldUpdateProject = dto.projectId !== undefined;
      const project = shouldUpdateProject
        ? dto.projectId
          ? await tx.projectMaintenance.findFirst({
              where: { companyId, id: parsePositiveBigIntId(String(dto.projectId), 'project ID'), deletedAt: null },
            })
          : null
        : null;

      const resolvedLines = linesInput ? await this.resolveLines(tx, companyId, linesInput) : null;

      // An unchanged type stays even if it was deactivated since; a new pick must be active.
      const memoType =
        dto.creditDebitTypeId && dto.creditDebitTypeId !== existing.creditDebitTypeId.toString()
          ? await resolveActiveCreditDebitType(tx, companyId, CreditDebitMemoKind.CREDIT, dto.creditDebitTypeId)
          : null;
      const updated = await tx.creditMemo.update({
        where: { id: memoId },
        data: {
          branchUnitId,
          creditDebitTypeId: memoType?.id ?? existing.creditDebitTypeId,
          creditMemoType: memoType?.name ?? existing.creditMemoType,
          currencyCode,
          documentDate: dto.documentDate ? new Date(dto.documentDate) : existing.documentDate,
          exchangeRate,
          partyCodeSnapshot: dto.partyCode?.trim() ?? existing.partyCodeSnapshot,
          partyId: party !== null ? (party?.id ?? null) : existing.partyId,
          partyNameSnapshot: dto.partyName?.trim() ?? existing.partyNameSnapshot,
          projectId: shouldUpdateProject ? (project?.id ?? null) : existing.projectId,
          rcCodeSnapshot: dto.rcCode !== undefined ? cleanOptional(dto.rcCode) : existing.rcCodeSnapshot,
          rcNameSnapshot: dto.rcName !== undefined ? cleanOptional(dto.rcName) : existing.rcNameSnapshot,
          remarks: dto.remarks !== undefined ? cleanOptional(dto.remarks) : existing.remarks,
          responsibilityCenterId: rc !== null ? (rc?.id ?? null) : existing.responsibilityCenterId,
          totalAmount: totals.debit,
          updatedByUserId: user.id,
        },
      });

      if (resolvedLines) {
        await this.replaceJournalEntries(tx, {
          branchUnitId,
          companyId,
          currencyCode,
          documentDate: updated.documentDate,
          exchangeRate,
          lines: resolvedLines,
          memoId: updated.id,
          remarks: updated.remarks,
          status: updated.status,
          transactionNo: updated.transactionNo,
        });
      }

      await this.recordFinancialAudit(tx, user, companyId, updated, 'UPDATE');
      return (await this.attachJournalEntries([updated], tx))[0];
    });

    return {
      message: 'Credit memo updated successfully.',
      memo: await this.mapMemoWithAuditUsers(memo),
      permissions: this.getPermissions(user, companyId),
    };
  }

  private assertStatusTransition(currentStatus: CreditMemoStatus, targetStatus: CreditMemoStatus) {
    if (!CreditMemoStatusTransitions[currentStatus].includes(targetStatus)) {
      throw new BadRequestException(`Cannot move credit memo from ${currentStatus} to ${targetStatus}.`);
    }
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateCreditMemoStatusDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, CreditMemoModuleCode, PermissionAction.UPDATE, 'You do not have permission to change credit memo status.');

    const memoId = parsePositiveBigIntId(id, 'credit memo ID');
    const existing = await this.findMemoOrThrow(companyId, memoId);
    const targetStatus = dto.status;

    if (existing.status === targetStatus) {
      const withEntries = (await this.attachJournalEntries([existing]))[0];
      return {
        message: 'Credit memo status is already up to date.',
        memo: await this.mapMemoWithAuditUsers(withEntries),
        permissions: this.getPermissions(user, companyId),
      };
    }

    this.assertStatusTransition(existing.status, targetStatus);
    if (existing.status === CreditMemoStatus.CANCELLED) {
      ensureModuleAction(user, companyId, CreditMemoModuleCode, PermissionAction.UNCANCEL, 'You do not have permission to uncancel credit memos.');
    } else if (targetStatus === CreditMemoStatus.CANCELLED) {
      ensureModuleAction(user, companyId, CreditMemoModuleCode, PermissionAction.CANCEL, 'You do not have permission to cancel credit memos.');
    }

    const memo = await this.prisma.$transaction(async (tx) => {
      // An unchanged type stays even if it was deactivated since; a new pick must be active.
      const memoType =
        dto.creditDebitTypeId && dto.creditDebitTypeId !== existing.creditDebitTypeId.toString()
          ? await resolveActiveCreditDebitType(tx, companyId, CreditDebitMemoKind.CREDIT, dto.creditDebitTypeId)
          : null;
      const updated = await tx.creditMemo.update({
        where: { id: memoId },
        data: {
          status: targetStatus,
          updatedByUserId: user.id,
          ...(targetStatus === CreditMemoStatus.POSTED
            ? { postedAt: new Date(), postedByUserId: user.id }
            : targetStatus === CreditMemoStatus.CANCELLED
              ? { cancelledAt: new Date(), cancelledByUserId: user.id }
              : targetStatus === CreditMemoStatus.DISAPPROVED
                ? { disapprovedAt: new Date(), disapprovedByUserId: user.id }
                : {}),
          ...(existing.status === CreditMemoStatus.CANCELLED ? { cancelledAt: null, cancelledByUserId: null } : {}),
        },
      });

      await tx.journalEntryHeader.updateMany({
        where: {
          companyId,
          referenceId: memoId,
          referenceType: CreditMemoReferenceType,
        },
        data: { status: this.getJournalEntryStatus(targetStatus) },
      });

      await this.recordFinancialAudit(tx, user, companyId, updated, 'STATUS_CHANGE');
      return (await this.attachJournalEntries([updated], tx))[0];
    });

    return {
      message: 'Credit memo status updated successfully.',
      memo: await this.mapMemoWithAuditUsers(memo),
      permissions: this.getPermissions(user, companyId),
    };
  }

  private async replaceJournalEntries(
    tx: Prisma.TransactionClient,
    {
      branchUnitId,
      companyId,
      currencyCode,
      documentDate,
      exchangeRate,
      lines,
      memoId,
      remarks,
      status,
      transactionNo,
    }: {
      branchUnitId: number;
      companyId: number;
      currencyCode: string;
      documentDate: Date;
      exchangeRate: number;
      lines: ResolvedLine[];
      memoId: bigint;
      remarks: string | null;
      status: CreditMemoStatus;
      transactionNo: string;
    },
  ) {
    await tx.journalEntryHeader.deleteMany({
      where: {
        companyId,
        referenceId: memoId,
        referenceType: CreditMemoReferenceType,
      },
    });

    const totals = getCreditMemoTotals(lines.map(({ input }) => input));
    const jeno = await this.resolveNextJournalEntryNo(tx, companyId);

    await tx.journalEntryHeader.create({
      data: {
        branchUnitId,
        companyId,
        currencyCode,
        exchangeRate,
        jeno,
        remarks,
        referenceId: memoId,
        referenceNo: transactionNo,
        referenceType: CreditMemoReferenceType,
        status: this.getJournalEntryStatus(status),
        totalCredit: totals.credit,
        totalDebit: totals.debit,
        transactionDate: documentDate,
        details: {
          create: lines.map(({ account, input, party, responsibilityCenter }) => ({
            accountCodeSnapshot: account.accountCode,
            accountId: account.id,
            accountTitleSnapshot: account.accountTitle,
            atcCode: cleanOptional(input.atcCode),
            credit: roundCurrency(Number(input.credit || 0)),
            debit: roundCurrency(Number(input.debit || 0)),
            lineNumber: input.lineNumber,
            particulars: cleanOptional(input.particulars),
            partyCodeSnapshot: party?.partyCodeNo ?? cleanOptional(input.partyCode),
            partyNameSnapshot: party ? party.partyName || party.tradeName || party.partyCodeNo : cleanOptional(input.partyName),
            refNo: cleanOptional(input.refNo),
            responsibilityCenterId: responsibilityCenter?.id ?? null,
            responsibilityCenterSnapshot: responsibilityCenter?.name ?? null,
            vatType: cleanOptional(input.vatType),
          })),
        },
      },
    });
  }

  private async resolveNextJournalEntryNo(tx: Prisma.TransactionClient, companyId: number) {
    const lockKey = (BigInt(JournalEntryNumberAdvisoryLockNamespace) << 32n) + BigInt(companyId);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockKey})`;

    const latest = await tx.journalEntryHeader.aggregate({
      where: { companyId },
      _max: { jeno: true },
    });

    return (latest._max.jeno ?? 0n) + 1n;
  }

  private async resolveLines(tx: Prisma.TransactionClient, companyId: number, lines: CreditMemoLineDto[]): Promise<ResolvedLine[]> {
    const resolved: ResolvedLine[] = [];

    for (const input of lines) {
      const account = await tx.chartAccount.findFirst({
        where: {
          companyId,
          accountCode: input.accountCode.trim(),
          isPostingAccount: true,
          deletedAt: null,
        },
      });

      if (!account) {
        throw new BadRequestException(`Line ${input.lineNumber} account code ${input.accountCode} not found or not a posting account.`);
      }

      const party = input.partyCode?.trim()
        ? await tx.party.findFirst({
            where: { companyId, partyCodeNo: input.partyCode.trim(), deletedAt: null },
          })
        : null;

      const rc = input.responsibilityCenter?.trim()
        ? await tx.responsibilityCenter.findFirst({
            where: { companyId, name: input.responsibilityCenter.trim(), deletedAt: null },
          })
        : null;

      resolved.push({
        account,
        input,
        party,
        responsibilityCenter: rc,
      });
    }

    return resolved;
  }

  private async attachJournalEntries(memos: CreditMemo[], client: Prisma.TransactionClient = this.prisma): Promise<CreditMemoWithEntries[]> {
    if (memos.length === 0) return [];

    const headers = await client.journalEntryHeader.findMany({
      where: {
        companyId: memos[0].companyId,
        referenceId: { in: memos.map((m) => m.id) },
        referenceType: CreditMemoReferenceType,
      },
      include: {
        details: { orderBy: { lineNumber: 'asc' } },
      },
    });

    const headerByMemoId = new Map(headers.map((h) => [h.referenceId.toString(), h]));

    return memos.map((memo) => {
      const header = headerByMemoId.get(memo.id.toString());
      const journalEntries: CreditMemoJournalEntry[] = header
        ? header.details.map((detail) => ({
            ...detail,
            currencyCode: header.currencyCode,
            exchangeRate: header.exchangeRate,
            referenceId: header.referenceId,
            referenceNo: header.referenceNo,
            referenceType: header.referenceType,
          }))
        : [];

      return {
        ...memo,
        journalEntries,
      };
    });
  }

  private async findMemoOrThrow(companyId: number, id: bigint, branchUnitId?: number) {
    const memo = await this.prisma.creditMemo.findFirst({
      where: {
        companyId,
        id,
        ...(branchUnitId ? { branchUnitId } : {}),
      },
      include: {
        project: {
          select: { id: true, projectCode: true, projectName: true },
        },
      },
    });

    if (!memo) {
      throw new NotFoundException('Credit memo not found.');
    }

    return memo;
  }

  private async mapMemoWithAuditUsers(memo: CreditMemoWithEntries) {
    const userNames = await resolveAuditUserNames(this.core, [
      memo.createdByUserId,
      memo.updatedByUserId,
      memo.submittedByUserId,
      memo.postedByUserId,
      memo.disapprovedByUserId,
      memo.cancelledByUserId,
    ]);

    return mapCreditMemo(memo, userNames);
  }

  private async resolveBranchUnitId(companyId: number, branchUnitId?: number) {
    if (branchUnitId) {
      const unit = await this.core.findFirstCompanyUnit({
        where: { companyId, id: branchUnitId, isActive: true },
      });
      if (unit) return unit.id;
    }

    const headOffice = await this.core.findFirstCompanyUnit({
      where: { companyId, type: CompanyUnitType.HEAD_OFFICE, isActive: true },
    });

    if (headOffice) return headOffice.id;

    const fallback = await this.core.findFirstCompanyUnit({
      where: { companyId, isActive: true },
      orderBy: { id: 'asc' },
    });

    if (!fallback) throw new BadRequestException('No active branch unit found.');
    return fallback.id;
  }

  private async resolveTransactionNumberForCreate(
    tx: Prisma.TransactionClient,
    { branchUnitId, companyId, requestedTransactionNo }: { branchUnitId: number; companyId: number; requestedTransactionNo?: string | null },
  ) {
    return resolveTransactionNumberForCompanyBranch(
      tx,
      {
        branchUnitId,
        companyId,
        moduleCode: CreditMemoModuleCode,
        requestedTransactionNumber: requestedTransactionNo,
        isIssued: async (transactionNo, context) => {
          const existing = await tx.creditMemo.findFirst({
            where: {
              ...(context.scope === 'branch' ? { branchUnitId } : {}),
              companyId,
              transactionNo: { equals: transactionNo, mode: 'insensitive' },
            },
            select: { id: true },
          });
          return Boolean(existing);
        },
      },
      this.core.numberingReferences(),
    );
  }

  private getJournalEntryStatus(status: CreditMemoStatus): string {
    switch (status) {
      case CreditMemoStatus.POSTED:
        return 'Posted';
      case CreditMemoStatus.CANCELLED:
        return 'Cancelled';
      case CreditMemoStatus.DISAPPROVED:
        return 'Disapproved';
      default:
        return 'Draft';
    }
  }

  private getPermissions(user: AuthUser, companyId: number) {
    return getModulePermissions(user, companyId, CreditMemoModuleCode, { includeCancel: true, includeUncancel: true });
  }
}
