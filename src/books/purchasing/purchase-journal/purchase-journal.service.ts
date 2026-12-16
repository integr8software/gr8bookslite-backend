import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ChartAccountStatus, Party, PartyStatus, Prisma, PurchaseJournalStatus, ResponsibilityCenterStatus } from '#gr8neo/prisma/books';
import { DefaultLimit, DefaultPage } from '../../../common/constants/pagination.constant';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { parseOptionalPositiveBigIntId, parsePositiveBigIntId } from '../../../common/utils/id.util';
import { cleanCurrencyCode, cleanOptional } from '../../../common/utils/string-normalization.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import {
  resolveTransactionNumberForCompanyBranch,
  suggestTransactionNumberForCompanyBranch,
} from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { CreatePurchaseJournalDto } from './dto/create-purchase-journal.dto';
import { GetPurchaseJournalListQueryDto } from './dto/get-purchase-journal-list-query.dto';
import { PurchaseJournalLineDto } from './dto/purchase-journal-line.dto';
import { UpdatePurchaseJournalDto } from './dto/update-purchase-journal.dto';
import { UpdatePurchaseJournalStatusDto } from './dto/update-purchase-journal-status.dto';
import {
  assertPurchaseJournalStatusTransition,
  getPurchaseJournalTotals,
  PurchaseJournalEditableStatuses,
  validatePurchaseJournalLines,
} from './purchase-journal-lines.util';

const PurchaseJournalModuleCode = 'PJ';
const PurchaseJournalEntityType = 'PurchaseJournal';
const PurchaseJournalModuleLabel = 'Purchase Journal';

type PurchaseJournalWriteClient = Prisma.TransactionClient;

@Injectable()
export class PurchaseJournalService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  async findAll(user: AuthUser, query: GetPurchaseJournalListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const branchUnitId = query.branchUnitId ? await this.resolveBranchUnitId(companyId, query.branchUnitId) : undefined;
    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const search = query.search?.trim();
    const where: Prisma.PurchaseJournalWhereInput = {
      companyId,
      branchUnitId,
      ...(search
        ? {
            OR: [
              { transNo: { contains: search, mode: 'insensitive' } },
              { partyCodeSnapshot: { contains: search, mode: 'insensitive' } },
              { partyNameSnapshot: { contains: search, mode: 'insensitive' } },
              { invoiceNo: { contains: search, mode: 'insensitive' } },
              { referenceNo: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [records, total] = await Promise.all([
      this.prisma.purchaseJournal.findMany({
        where,
        include: this.include(),
        orderBy: [{ journalDate: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.purchaseJournal.count({ where }),
    ]);

    return {
      purchaseJournals: records.map((record) => this.map(record)),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const record = await this.findRecordOrThrow(companyId, parsePositiveBigIntId(id));
    return { purchaseJournal: this.map(record) };
  }

  async suggestTransactionNumber(user: AuthUser, branchUnitId?: number) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const resolvedBranchUnitId = await this.resolveBranchUnitId(companyId, branchUnitId);

    return suggestTransactionNumberForCompanyBranch(
      this.prisma,
      { branchUnitId: resolvedBranchUnitId, companyId, moduleCode: PurchaseJournalModuleCode },
      this.core.numberingReferences(),
    );
  }

  async create(user: AuthUser, dto: CreatePurchaseJournalDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const isDraft = dto.saveAsDraft === true;
    const lines = validatePurchaseJournalLines(dto.lines, { isDraft });
    const status = isDraft ? PurchaseJournalStatus.DRAFT : PurchaseJournalStatus.FOR_APPROVAL;

    const record = await this.prisma.$transaction(async (tx) => {
      const party = await this.resolveParty(tx, companyId, dto.partyCode);
      const responsibilityCenter = await this.resolveHeaderResponsibilityCenter(tx, companyId, dto.responsibilityCenterId);
      const detailData = await this.buildDetailData(tx, companyId, lines);
      const transNo = await this.resolveTransactionNumberForCreate(tx, companyId, branchUnitId, dto.transNo);

      const created = await tx.purchaseJournal.create({
        data: {
          ...this.buildHeaderData(dto, { party, responsibilityCenter, lines, status, userId: user.id }),
          companyId,
          branchUnitId,
          transNo,
          createdByUserId: user.id,
          details: { create: detailData },
        },
        include: this.include(),
      });

      await this.writeAuditEvent(
        user,
        companyId,
        created.id,
        created.transNo,
        'CREATE',
        `Purchase Journal ${created.transNo} was created${isDraft ? ' as a draft' : ' and submitted'}.`,
        { status: created.status },
      );
      return created;
    });

    return { purchaseJournal: this.map(record) };
  }

  async update(user: AuthUser, id: string, dto: UpdatePurchaseJournalDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const recordId = parsePositiveBigIntId(id);
    const existing = await this.findRecordOrThrow(companyId, recordId);

    if (!PurchaseJournalEditableStatuses.includes(existing.status)) {
      throw new BadRequestException(`A ${existing.status} purchase journal can no longer be edited.`);
    }

    const merged: CreatePurchaseJournalDto = {
      saveAsDraft: dto.saveAsDraft,
      transNo: dto.transNo ?? existing.transNo,
      journalDate: dto.journalDate ?? existing.journalDate.toISOString(),
      postingDate: dto.postingDate !== undefined ? dto.postingDate : (existing.postingDate?.toISOString() ?? null),
      partyCode: dto.partyCode ?? existing.partyCodeSnapshot,
      supplierAddress: dto.supplierAddress !== undefined ? dto.supplierAddress : existing.supplierAddress,
      supplierTin: dto.supplierTin !== undefined ? dto.supplierTin : existing.supplierTin,
      invoiceNo: dto.invoiceNo !== undefined ? dto.invoiceNo : existing.invoiceNo,
      invoiceDate: dto.invoiceDate !== undefined ? dto.invoiceDate : (existing.invoiceDate?.toISOString() ?? null),
      referenceNo: dto.referenceNo !== undefined ? dto.referenceNo : existing.referenceNo,
      terms: dto.terms !== undefined ? dto.terms : existing.terms,
      dueDate: dto.dueDate !== undefined ? dto.dueDate : (existing.dueDate?.toISOString() ?? null),
      currency: dto.currency ?? existing.currencyCode,
      exchangeRate: dto.exchangeRate ?? Number(existing.exchangeRate),
      responsibilityCenterId: dto.responsibilityCenterId !== undefined ? dto.responsibilityCenterId : (existing.responsibilityCenterId?.toString() ?? null),
      remarks: dto.remarks !== undefined ? dto.remarks : existing.remarks,
      lines: dto.lines ?? existing.details.map((detail) => this.mapDetail(detail)),
    };

    const transNo = merged.transNo?.trim() || existing.transNo;
    if (transNo !== existing.transNo) {
      await this.ensureTransactionNoAvailable(companyId, existing.branchUnitId, transNo, recordId);
    }

    const isDraft = dto.saveAsDraft === true;
    const lines = validatePurchaseJournalLines(merged.lines, { isDraft });
    const status = isDraft ? PurchaseJournalStatus.DRAFT : PurchaseJournalStatus.FOR_APPROVAL;

    const updated = await this.prisma.$transaction(async (tx) => {
      const party = await this.resolveParty(tx, companyId, merged.partyCode);
      const responsibilityCenter = await this.resolveHeaderResponsibilityCenter(tx, companyId, merged.responsibilityCenterId);
      const detailData = await this.buildDetailData(tx, companyId, lines);

      await tx.purchaseJournalDetail.deleteMany({ where: { purchaseJournalId: recordId } });
      const saved = await tx.purchaseJournal.update({
        where: { id: recordId },
        data: {
          ...this.buildHeaderData(merged, { party, responsibilityCenter, lines, status, userId: user.id }),
          transNo,
          details: { create: detailData },
        },
        include: this.include(),
      });

      await this.writeAuditEvent(user, companyId, saved.id, saved.transNo, 'UPDATE', `Purchase Journal ${saved.transNo} was saved.`, {
        fromStatus: existing.status,
        saveAsDraft: isDraft,
        status: saved.status,
      });
      return saved;
    });

    return { purchaseJournal: this.map(updated) };
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdatePurchaseJournalStatusDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const record = await this.findRecordOrThrow(companyId, parsePositiveBigIntId(id));
    assertPurchaseJournalStatusTransition(record.status, dto.status);

    const now = new Date();
    const userId = user.id;
    const updated = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.purchaseJournal.updateMany({
        where: { id: record.id, companyId, status: record.status },
        data: {
          status: dto.status,
          updatedByUserId: userId,
          ...(dto.status === PurchaseJournalStatus.POSTED ? { postedByUserId: userId, postedAt: now } : {}),
          ...(dto.status === PurchaseJournalStatus.DISAPPROVED ? { disapprovedByUserId: userId, disapprovedAt: now } : {}),
          ...(dto.status === PurchaseJournalStatus.CANCELLED ? { cancelledByUserId: userId, cancelledAt: now } : {}),
        },
      });
      if (changed.count === 0) {
        throw new ConflictException('This purchase journal was changed by someone else. Refresh and try again.');
      }

      const saved = await tx.purchaseJournal.findUniqueOrThrow({ where: { id: record.id }, include: this.include() });
      await this.writeAuditEvent(
        user,
        companyId,
        saved.id,
        saved.transNo,
        'STATUS_CHANGE',
        `Purchase Journal ${saved.transNo} status changed from ${record.status} to ${saved.status}.`,
        { fromStatus: record.status, status: saved.status },
      );
      return saved;
    });

    return { purchaseJournal: this.map(updated) };
  }

  async deleteDraft(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const recordId = parsePositiveBigIntId(id);
    const existing = await this.findRecordOrThrow(companyId, recordId);

    if (existing.status !== PurchaseJournalStatus.DRAFT) {
      throw new BadRequestException('Only draft purchase journals can be discarded.');
    }

    await this.prisma.$transaction(async (tx) => {
      const deleted = await tx.purchaseJournal.deleteMany({ where: { id: recordId, companyId, status: PurchaseJournalStatus.DRAFT } });
      if (deleted.count === 0) {
        throw new BadRequestException('This purchase journal is no longer a draft. Refresh and try again.');
      }
      await this.writeAuditEvent(user, companyId, existing.id, existing.transNo, 'DELETE', `Draft Purchase Journal ${existing.transNo} was deleted.`, {
        status: existing.status,
      });
    });

    return { message: 'Draft purchase journal deleted.' };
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
        entityType: PurchaseJournalEntityType,
        entityId: recordId.toString(),
        metadata: { description, module: PurchaseJournalModuleLabel, referenceNo: transNo, ...details },
      },
    });
  }

  private async resolveParty(tx: PurchaseJournalWriteClient, companyId: number, partyCode: string) {
    const code = partyCode?.trim();
    if (!code) throw new BadRequestException('Select a supplier.');

    const party = await tx.party.findFirst({
      where: { companyId, partyCodeNo: code, deletedAt: null, status: PartyStatus.ACTIVE },
    });
    if (!party) throw new BadRequestException('Select a valid supplier from Parties.');
    return party;
  }

  private async resolveHeaderResponsibilityCenter(tx: PurchaseJournalWriteClient, companyId: number, value?: string | null) {
    const id = parseOptionalPositiveBigIntId(value, 'responsibilityCenterId');
    if (!id) return null;

    const center = await tx.responsibilityCenter.findFirst({
      where: { id, companyId, deletedAt: null, status: ResponsibilityCenterStatus.ACTIVE },
    });
    if (!center) throw new BadRequestException('Select a valid Responsibility Center from maintenance.');
    return center;
  }

  private async buildDetailData(tx: PurchaseJournalWriteClient, companyId: number, lines: PurchaseJournalLineDto[]) {
    const accountCodes = [...new Set(lines.map((line) => line.accountCode.trim()))];
    const partyCodes = [...new Set(lines.map((line) => line.partyCode?.trim()).filter((code): code is string => Boolean(code)))];
    const centerNames = [...new Set(lines.map((line) => line.responsibilityCenter?.trim()).filter((name): name is string => Boolean(name)))];

    const [accounts, parties, centers] = await Promise.all([
      tx.chartAccount.findMany({
        where: { companyId, accountCode: { in: accountCodes }, isPostingAccount: true, deletedAt: null, status: ChartAccountStatus.ACTIVE },
      }),
      tx.party.findMany({ where: { companyId, partyCodeNo: { in: partyCodes }, deletedAt: null } }),
      tx.responsibilityCenter.findMany({ where: { companyId, name: { in: centerNames }, deletedAt: null } }),
    ]);
    const accountMap = new Map(accounts.map((account) => [account.accountCode, account]));
    const partyMap = new Map(parties.map((party) => [party.partyCodeNo, party]));
    const centerMap = new Map(centers.map((center) => [center.name, center]));

    return lines.map((line, index) => {
      const account = accountMap.get(line.accountCode.trim());
      if (!account) {
        throw new BadRequestException(`Entry line ${index + 1}: account ${line.accountCode} was not found or is not a posting account.`);
      }
      const party = line.partyCode?.trim() ? partyMap.get(line.partyCode.trim()) : undefined;
      const center = line.responsibilityCenter?.trim() ? centerMap.get(line.responsibilityCenter.trim()) : undefined;

      return {
        companyId,
        lineNumber: index + 1,
        accountId: account.id,
        accountCodeSnapshot: account.accountCode,
        accountTitleSnapshot: account.accountTitle,
        debit: new Prisma.Decimal(line.debit || 0),
        credit: new Prisma.Decimal(line.credit || 0),
        partyId: party?.id ?? null,
        partyCodeSnapshot: party?.partyCodeNo ?? cleanOptional(line.partyCode),
        partyNameSnapshot: party ? this.getPartyName(party) : cleanOptional(line.partyName),
        vatType: cleanOptional(line.vatType),
        atcCode: cleanOptional(line.atcCode),
        responsibilityCenterId: center?.id ?? null,
        responsibilityCenterSnapshot: center?.name ?? cleanOptional(line.responsibilityCenter),
        particulars: cleanOptional(line.particulars),
        refNo: cleanOptional(line.refNo),
      };
    });
  }

  private buildHeaderData(
    dto: CreatePurchaseJournalDto,
    {
      party,
      responsibilityCenter,
      lines,
      status,
      userId,
    }: {
      party: Party;
      responsibilityCenter: { id: bigint; name: string } | null;
      lines: PurchaseJournalLineDto[];
      status: PurchaseJournalStatus;
      userId: number;
    },
  ) {
    const totals = getPurchaseJournalTotals(lines);
    return {
      partyId: party.id,
      responsibilityCenterId: responsibilityCenter?.id ?? null,
      journalDate: new Date(dto.journalDate),
      postingDate: toOptionalDate(dto.postingDate),
      partyCodeSnapshot: party.partyCodeNo,
      partyNameSnapshot: this.getPartyName(party),
      supplierAddress: cleanOptional(dto.supplierAddress),
      supplierTin: cleanOptional(dto.supplierTin),
      invoiceNo: cleanOptional(dto.invoiceNo),
      invoiceDate: toOptionalDate(dto.invoiceDate),
      referenceNo: cleanOptional(dto.referenceNo),
      terms: cleanOptional(dto.terms),
      dueDate: toOptionalDate(dto.dueDate),
      currencyCode: cleanCurrencyCode(dto.currency) ?? 'PHP',
      exchangeRate: new Prisma.Decimal(dto.exchangeRate || 1),
      rcNameSnapshot: responsibilityCenter?.name ?? null,
      totalDebit: new Prisma.Decimal(totals.debit),
      totalCredit: new Prisma.Decimal(totals.credit),
      remarks: cleanOptional(dto.remarks),
      status,
      updatedByUserId: userId,
      ...(status === PurchaseJournalStatus.FOR_APPROVAL ? { submittedByUserId: userId, submittedAt: new Date() } : {}),
    };
  }

  private async resolveTransactionNumberForCreate(tx: PurchaseJournalWriteClient, companyId: number, branchUnitId: number, requestedTransNo?: string | null) {
    return resolveTransactionNumberForCompanyBranch(
      tx,
      {
        branchUnitId,
        companyId,
        moduleCode: PurchaseJournalModuleCode,
        requestedTransactionNumber: requestedTransNo,
        isIssued: async (transNo, context) => {
          const existing = await tx.purchaseJournal.findFirst({
            where: {
              ...(context.scope === 'branch' ? { branchUnitId } : {}),
              companyId,
              transNo: { equals: transNo, mode: 'insensitive' },
            },
            select: { id: true },
          });
          return Boolean(existing);
        },
      },
      this.core.numberingReferences(),
    );
  }

  private async ensureTransactionNoAvailable(companyId: number, branchUnitId: number, transNo: string, currentId: bigint) {
    const existing = await this.prisma.purchaseJournal.findFirst({
      where: { companyId, branchUnitId, transNo: { equals: transNo, mode: 'insensitive' }, NOT: { id: currentId } },
      select: { id: true },
    });
    if (existing) throw new ConflictException('Purchase journal number already exists for this branch.');
  }

  private async resolveBranchUnitId(companyId: number, branchUnitId?: number) {
    const branch = await this.core.findFirstCompanyUnit({
      where: { companyId, id: branchUnitId, isActive: true },
      orderBy: { id: 'asc' },
    });
    if (!branch) throw new BadRequestException('Select a valid branch for this purchase journal.');
    return branch.id;
  }

  private async findRecordOrThrow(companyId: number, id: bigint) {
    const record = await this.prisma.purchaseJournal.findFirst({ where: { id, companyId }, include: this.include() });
    if (!record) throw new NotFoundException('Purchase journal not found.');
    return record;
  }

  private include() {
    return {
      details: { orderBy: { lineNumber: 'asc' } },
    } satisfies Prisma.PurchaseJournalInclude;
  }

  private mapDetail(detail: Prisma.PurchaseJournalDetailGetPayload<object>): PurchaseJournalLineDto {
    return {
      id: detail.id.toString(),
      accountCode: detail.accountCodeSnapshot,
      accountTitle: detail.accountTitleSnapshot,
      debit: Number(detail.debit),
      credit: Number(detail.credit),
      partyCode: detail.partyCodeSnapshot,
      partyName: detail.partyNameSnapshot,
      vatType: detail.vatType,
      atcCode: detail.atcCode,
      responsibilityCenter: detail.responsibilityCenterSnapshot,
      particulars: detail.particulars,
      refNo: detail.refNo,
    };
  }

  private map(record: Prisma.PurchaseJournalGetPayload<{ include: ReturnType<PurchaseJournalService['include']> }>) {
    return {
      id: record.id.toString(),
      branchUnitId: record.branchUnitId,
      transNo: record.transNo,
      journalDate: toDateOnly(record.journalDate),
      postingDate: toDateOnly(record.postingDate),
      partyId: record.partyId.toString(),
      partyCode: record.partyCodeSnapshot,
      partyName: record.partyNameSnapshot,
      supplierAddress: record.supplierAddress,
      supplierTin: record.supplierTin,
      invoiceNo: record.invoiceNo,
      invoiceDate: toDateOnly(record.invoiceDate),
      referenceNo: record.referenceNo,
      terms: record.terms,
      dueDate: toDateOnly(record.dueDate),
      currency: record.currencyCode,
      exchangeRate: Number(record.exchangeRate),
      responsibilityCenterId: record.responsibilityCenterId?.toString() ?? null,
      responsibilityCenter: record.rcNameSnapshot,
      totalDebit: Number(record.totalDebit),
      totalCredit: Number(record.totalCredit),
      remarks: record.remarks,
      status: record.status,
      lines: record.details.map((detail) => this.mapDetail(detail)),
      submittedAt: record.submittedAt?.toISOString() ?? null,
      postedAt: record.postedAt?.toISOString() ?? null,
      disapprovedAt: record.disapprovedAt?.toISOString() ?? null,
      cancelledAt: record.cancelledAt?.toISOString() ?? null,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  private getPartyName(party: Party) {
    return (
      party.partyName || party.tradeName || [party.firstName, party.middleName, party.lastName, party.suffixName].filter(Boolean).join(' ') || party.partyCodeNo
    );
  }
}

function toOptionalDate(value?: string | null) {
  const cleaned = cleanOptional(value);
  return cleaned ? new Date(cleaned) : null;
}

function toDateOnly(value: Date | null) {
  return value ? value.toISOString().slice(0, 10) : null;
}
