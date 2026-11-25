import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { BankDepositSourceType, BankDepositStatus, ChartAccountStatus } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { CompanyUnitType, MembershipRole, MembershipStatus } from '#gr8neo/prisma/core';
import { SaveBankDepositDto } from './dto/save-bank-deposit.dto';

const ModuleCode = 'BD';
const SourceModels = [
  { type: BankDepositSourceType.OFFICIAL_RECEIPT, model: 'officialReceipt', detailModel: 'officialReceiptDetails' },
  { type: BankDepositSourceType.COLLECTION_RECEIPT, model: 'collectionReceipt', detailModel: 'collectionReceiptDetails' },
  { type: BankDepositSourceType.ACKNOWLEDGEMENT_RECEIPT, model: 'acknowledgementReceipt', detailModel: 'acknowledgementReceiptDetails' },
  { type: BankDepositSourceType.PROVISIONAL_RECEIPT, model: 'provisionalReceipt', detailModel: 'provisionalReceiptDetails' },
] as const;

type EligibleSource = {
  sourceType: BankDepositSourceType;
  sourceDetailId: string;
  sourceTransactionId: string;
  sourceTransactionNo: string;
  sourceDocumentDate: string;
  partyName: string;
  paymentMethod: string;
  checkNo: string | null;
  amount: number;
  currencyCode: string;
};

type SourceWarning = {
  sourceType: BankDepositSourceType;
  sourceDetailId: string;
  sourceTransactionId: string;
  sourceTransactionNo: string;
  reason: 'MISSING_CHECK_NUMBER';
};

@Injectable()
export class BankDepositService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  async findAll(user: AuthUser, requestedBranchUnitId?: number) {
    const { companyId, branchUnitId } = await this.authorize(user, PermissionAction.VIEW, requestedBranchUnitId);
    const deposits = await this.prisma.bankDeposit.findMany({
      where: { companyId, ...(branchUnitId ? { branchUnitId } : {}) },
      include: { bankAccount: { include: { coa: { select: { accountCode: true } } } }, details: { orderBy: { lineNumber: 'asc' } } },
      orderBy: [{ depositDate: 'desc' }, { id: 'desc' }],
    });
    return { deposits: deposits.map((deposit) => this.mapDeposit(deposit)), permissions: this.getPermissions(user, companyId) };
  }

  async findOne(user: AuthUser, id: string) {
    const { companyId } = await this.authorize(user, PermissionAction.VIEW);
    const deposit = await this.prisma.bankDeposit.findFirst({
      where: { id: parsePositiveBigIntId(id), companyId },
      include: { bankAccount: { include: { coa: { select: { accountCode: true } } } }, details: { orderBy: { lineNumber: 'asc' } } },
    });
    if (!deposit) throw new NotFoundException('Bank Deposit not found.');
    return { deposit: this.mapDeposit(deposit) };
  }

  async findEligibleSources(user: AuthUser, requestedBranchUnitId?: number) {
    const { companyId, branchUnitId } = await this.authorize(user, PermissionAction.VIEW, requestedBranchUnitId);
    const reserved = await this.prisma.bankDepositDetail.findMany({
      where: { companyId, ...(branchUnitId ? { branchUnitId } : {}), bankDeposit: { status: { not: BankDepositStatus.CANCELLED } } },
      select: { sourceType: true, sourceDetailId: true },
    });
    const reservedKeys = new Set(reserved.map((item) => `${item.sourceType}:${item.sourceDetailId}`));
    const availability = await this.readPostedReceiptSources(companyId, branchUnitId);
    const sources = availability.sources.filter((source) => !reservedKeys.has(`${source.sourceType}:${source.sourceDetailId}`));
    const warnings = availability.warnings.filter((source) => !reservedKeys.has(`${source.sourceType}:${source.sourceDetailId}`));
    return { sources, total: sources.length, warnings };
  }

  async create(user: AuthUser, dto: SaveBankDepositDto) {
    const { companyId, branchUnitId } = await this.authorize(user, PermissionAction.CREATE, dto.branchUnitId);
    const bankAccountId = parsePositiveBigIntId(dto.bankAccountId);
    const bank = await this.assertActiveBank(companyId, bankAccountId);
    const sources = await this.resolveAndValidateSources(companyId, branchUnitId, dto.sources);
    this.assertSourceCurrency(sources, bank.currencyCode);
    const deposit = await this.prisma.$transaction(async (tx) => {
      await this.lockSources(tx, companyId, branchUnitId);
      await this.assertUnreserved(tx, companyId, branchUnitId, sources);
      const created = await tx.bankDeposit.create({
        data: {
          companyId,
          branchUnitId,
          bankAccountId,
          transactionNo: `TEMP-${randomUUID()}`,
          depositDate: new Date(`${dto.depositDate.slice(0, 10)}T00:00:00.000Z`),
          currencyCode: sources[0].currencyCode,
          depositSlipNo: dto.depositSlipNo?.trim() || null,
          remarks: dto.remarks?.trim() || null,
          totalAmount: sources.reduce((sum, source) => sum + source.amount, 0),
          createdByUserId: user.id,
          details: { create: sources.map((source, index) => this.toDetailInput(source, companyId, branchUnitId, index + 1)) },
        },
        include: { bankAccount: { include: { coa: { select: { accountCode: true } } } }, details: { orderBy: { lineNumber: 'asc' } } },
      });
      return tx.bankDeposit.update({
        where: { id: created.id },
        data: { transactionNo: `BD-${String(created.id).padStart(8, '0')}` },
        include: { bankAccount: { include: { coa: { select: { accountCode: true } } } }, details: { orderBy: { lineNumber: 'asc' } } },
      });
    });
    return { deposit: this.mapDeposit(deposit) };
  }

  async update(user: AuthUser, id: string, dto: SaveBankDepositDto) {
    const { companyId } = await this.authorize(user, PermissionAction.UPDATE, dto.branchUnitId);
    const depositId = parsePositiveBigIntId(id);
    const existing = await this.prisma.bankDeposit.findFirst({ where: { id: depositId, companyId } });
    if (!existing) throw new NotFoundException('Bank Deposit not found.');
    if (existing.status !== BankDepositStatus.DRAFT) throw new ConflictException('Only draft bank deposits can be updated.');
    const branchUnitId = existing.branchUnitId;
    if (dto.branchUnitId !== branchUnitId) throw new BadRequestException('A bank deposit cannot be moved to another branch.');
    const bankAccountId = parsePositiveBigIntId(dto.bankAccountId);
    const bank = await this.assertActiveBank(companyId, bankAccountId);
    const sources = await this.resolveAndValidateSources(companyId, branchUnitId, dto.sources);
    this.assertSourceCurrency(sources, bank.currencyCode);
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.lockSources(tx, companyId, branchUnitId);
      await this.assertUnreserved(tx, companyId, branchUnitId, sources, depositId);
      await tx.bankDepositDetail.deleteMany({ where: { bankDepositId: depositId } });
      return tx.bankDeposit.update({
        where: { id: depositId },
        data: {
          bankAccountId,
          depositDate: new Date(`${dto.depositDate.slice(0, 10)}T00:00:00.000Z`),
          currencyCode: sources[0].currencyCode,
          depositSlipNo: dto.depositSlipNo?.trim() || null,
          remarks: dto.remarks?.trim() || null,
          totalAmount: sources.reduce((sum, source) => sum + source.amount, 0),
          updatedByUserId: user.id,
          details: { create: sources.map((source, index) => this.toDetailInput(source, companyId, branchUnitId, index + 1)) },
        },
        include: { bankAccount: { include: { coa: { select: { accountCode: true } } } }, details: { orderBy: { lineNumber: 'asc' } } },
      });
    });
    return { deposit: this.mapDeposit(updated) };
  }

  async post(user: AuthUser, id: string) {
    const { companyId } = await this.authorize(user, PermissionAction.UPDATE);
    const depositId = parsePositiveBigIntId(id);
    const existing = await this.prisma.bankDeposit.findFirst({
      where: { id: depositId, companyId },
      include: { details: true },
    });
    if (!existing) throw new NotFoundException('Bank Deposit not found.');
    if (existing.status !== BankDepositStatus.DRAFT) throw new ConflictException('Only draft bank deposits can be posted.');
    if (existing.details.length === 0) throw new BadRequestException('Select at least one cash or check receipt item before posting.');
    const sources = existing.details.map((detail) => ({ sourceType: detail.sourceType, sourceDetailId: String(detail.sourceDetailId) }));
    const updated = await this.prisma.$transaction(async (tx) => {
      await this.lockSources(tx, companyId, existing.branchUnitId);
      await this.assertUnreserved(tx, companyId, existing.branchUnitId, sources, depositId);
      const currentSources = await this.resolveAndValidateSources(companyId, existing.branchUnitId, sources);
      const bank = await this.assertActiveBank(companyId, existing.bankAccountId, tx);
      this.assertSourceCurrency(currentSources, bank.currencyCode);
      return tx.bankDeposit.update({
        where: { id: depositId },
        data: {
          status: BankDepositStatus.POSTED,
          totalAmount: currentSources.reduce((sum, source) => sum + source.amount, 0),
          currencyCode: currentSources[0].currencyCode,
          postedByUserId: user.id,
          postedAt: new Date(),
          details: { deleteMany: {}, create: currentSources.map((source, index) => this.toDetailInput(source, companyId, existing.branchUnitId, index + 1)) },
        },
        include: { bankAccount: { include: { coa: { select: { accountCode: true } } } }, details: { orderBy: { lineNumber: 'asc' } } },
      });
    });
    return { deposit: this.mapDeposit(updated) };
  }

  async cancel(user: AuthUser, id: string) {
    const { companyId } = await this.authorize(user, PermissionAction.CANCEL);
    const depositId = parsePositiveBigIntId(id);
    const deposit = await this.prisma.bankDeposit.findFirst({ where: { id: depositId, companyId } });
    if (!deposit) throw new NotFoundException('Bank Deposit not found.');
    if (deposit.status !== BankDepositStatus.DRAFT) throw new ConflictException('Only draft bank deposits can be cancelled.');
    const updated = await this.prisma.bankDeposit.update({
      where: { id: depositId },
      data: { status: BankDepositStatus.CANCELLED, cancelledByUserId: user.id, cancelledAt: new Date() },
      include: { bankAccount: { include: { coa: { select: { accountCode: true } } } }, details: { orderBy: { lineNumber: 'asc' } } },
    });
    return { deposit: this.mapDeposit(updated) };
  }

  private async readPostedReceiptSources(companyId: number, branchUnitId?: number, requested?: SaveBankDepositDto['sources']) {
    const sources: EligibleSource[] = [];
    const warnings: SourceWarning[] = [];
    for (const sourceModel of SourceModels) {
      const detailIds = requested?.filter((source) => source.sourceType === sourceModel.type).map((source) => parsePositiveBigIntId(source.sourceDetailId));
      if (requested && !detailIds?.length) continue;
      const model = (this.prisma as any)[sourceModel.model];
      const receipts = await model.findMany({
        where: {
          companyId,
          ...(branchUnitId ? { branchUnitId } : {}),
          status: 'POSTED',
          deletedAt: null,
          ...(detailIds ? { details: { some: { id: { in: detailIds } } } } : {}),
        },
        include: {
          payment: { select: { name: true } },
          details: detailIds ? { where: { id: { in: detailIds } } } : true,
        },
        orderBy: [{ documentDate: 'asc' }, { id: 'asc' }],
      });
      for (const receipt of receipts) {
        const paymentMethod = String(receipt.payment?.name ?? '');
        for (const detail of receipt.details) {
          const checkNo = detail.checkNo?.trim() || null;
          // Cash receipts intentionally have no paymentId in the receipt form.
          // If the payment type is absent, infer the line method from its check number.
          const effectivePaymentMethod = paymentMethod || (checkNo ? 'Check' : 'Cash');
          const isCash = /cash/i.test(effectivePaymentMethod);
          const isCheck = /check|cheque/i.test(effectivePaymentMethod);
          const isCashOrCheck = Boolean(checkNo) || isCash;
          const amount = Number(detail.totalReceived ?? detail.grossAmount ?? 0);
          if (isCheck && !checkNo && amount > 0) {
            warnings.push({
              sourceType: sourceModel.type,
              sourceDetailId: String(detail.id),
              sourceTransactionId: String(receipt.id),
              sourceTransactionNo: receipt.transactionNo,
              reason: 'MISSING_CHECK_NUMBER',
            });
          }
          if (!isCashOrCheck || (isCheck && !checkNo) || amount <= 0) continue;
          sources.push({
            sourceType: sourceModel.type,
            sourceDetailId: String(detail.id),
            sourceTransactionId: String(receipt.id),
            sourceTransactionNo: receipt.transactionNo,
            sourceDocumentDate: new Date(receipt.documentDate).toISOString().slice(0, 10),
            partyName: receipt.partyNameSnapshot || receipt.billToNameSnapshot || 'Unspecified customer',
            paymentMethod: effectivePaymentMethod,
            checkNo,
            amount,
            currencyCode: String(receipt.currencyCode ?? '')
              .trim()
              .toUpperCase(),
          });
        }
      }
    }
    return { sources, warnings };
  }

  private async resolveAndValidateSources(companyId: number, branchUnitId: number, requested: SaveBankDepositDto['sources']) {
    if (!requested?.length) throw new BadRequestException('Select at least one receipt item for this deposit.');
    const unique = new Set<string>();
    for (const source of requested) {
      const key = `${source.sourceType}:${source.sourceDetailId}`;
      if (unique.has(key)) throw new BadRequestException('A receipt item can only be selected once per deposit.');
      unique.add(key);
      if (!SourceModels.some((item) => item.type === source.sourceType)) throw new BadRequestException('Unsupported receipt source type.');
    }
    const { sources: available } = await this.readPostedReceiptSources(companyId, branchUnitId, requested);
    return requested.map((source) => {
      const resolved = available.find((item) => item.sourceType === source.sourceType && item.sourceDetailId === source.sourceDetailId);
      if (!resolved) throw new ConflictException('A selected receipt item is no longer posted or eligible for deposit. Refresh the source list.');
      return resolved;
    });
  }

  private async assertUnreserved(
    tx: any,
    companyId: number,
    branchUnitId: number,
    sources: Array<{ sourceType: BankDepositSourceType; sourceDetailId: string }>,
    exceptDepositId?: bigint,
  ) {
    for (const source of sources) {
      const existing = await tx.bankDepositDetail.findFirst({
        where: {
          companyId,
          branchUnitId,
          sourceType: source.sourceType,
          sourceDetailId: BigInt(source.sourceDetailId),
          ...(exceptDepositId ? { bankDepositId: { not: exceptDepositId } } : {}),
          bankDeposit: { status: { not: BankDepositStatus.CANCELLED } },
        },
        select: { id: true },
      });
      if (existing) throw new ConflictException('A selected receipt item is already reserved by another bank deposit.');
    }
  }

  private async lockSources(tx: any, companyId: number, branchUnitId: number) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${companyId}::int, ${branchUnitId}::int)`;
  }

  private assertSourceCurrency(sources: EligibleSource[], bankCurrencyCode: string | null) {
    const currencies = new Set(sources.map((source) => source.currencyCode));
    if (currencies.size !== 1 || currencies.has('')) throw new BadRequestException('A bank deposit can include receipt items in one currency only.');
    if (bankCurrencyCode && bankCurrencyCode.trim().toUpperCase() !== sources[0].currencyCode) {
      throw new BadRequestException('Receipt currency must match the selected bank account currency.');
    }
  }

  private async assertActiveBank(companyId: number, bankAccountId: bigint, client: any = this.prisma) {
    const bank = await client.bankAccount.findFirst({
      where: { id: bankAccountId, companyId, status: ChartAccountStatus.ACTIVE },
      select: { id: true, currencyCode: true },
    });
    if (!bank) throw new BadRequestException('Select an active bank account belonging to this company.');
    return bank;
  }

  private toDetailInput(source: EligibleSource, companyId: number, branchUnitId: number, lineNumber: number) {
    return {
      companyId,
      branchUnitId,
      lineNumber,
      sourceType: source.sourceType,
      sourceDetailId: BigInt(source.sourceDetailId),
      sourceTransactionId: BigInt(source.sourceTransactionId),
      sourceTransactionNo: source.sourceTransactionNo,
      sourceDocumentDate: new Date(`${source.sourceDocumentDate}T00:00:00.000Z`),
      partyName: source.partyName,
      paymentMethod: source.paymentMethod,
      checkNo: source.checkNo,
      amount: source.amount,
      currencyCode: source.currencyCode,
    };
  }

  private mapDeposit(deposit: any) {
    return {
      id: String(deposit.id),
      companyId: deposit.companyId,
      branchUnitId: deposit.branchUnitId,
      transactionNo: deposit.transactionNo,
      depositDate: new Date(deposit.depositDate).toISOString().slice(0, 10),
      currencyCode: deposit.currencyCode,
      depositSlipNo: deposit.depositSlipNo,
      remarks: deposit.remarks,
      totalAmount: Number(deposit.totalAmount),
      status: deposit.status,
      bankAccount: {
        id: String(deposit.bankAccount.id),
        bankName: deposit.bankAccount.bankName,
        branch: deposit.bankAccount.branch,
        accountNumber: deposit.bankAccount.accountNumber,
        accountName: deposit.bankAccount.accountName,
        accountCode: deposit.bankAccount.coa.accountCode,
      },
      details: deposit.details.map((detail: any) => ({
        id: String(detail.id),
        sourceType: detail.sourceType,
        sourceDetailId: String(detail.sourceDetailId),
        sourceTransactionId: String(detail.sourceTransactionId),
        sourceTransactionNo: detail.sourceTransactionNo,
        sourceDocumentDate: new Date(detail.sourceDocumentDate).toISOString().slice(0, 10),
        partyName: detail.partyName,
        paymentMethod: detail.paymentMethod,
        checkNo: detail.checkNo,
        amount: Number(detail.amount),
        currencyCode: detail.currencyCode,
      })),
      createdAt: deposit.createdAt,
      updatedAt: deposit.updatedAt,
      postedAt: deposit.postedAt,
    };
  }

  private async authorize(user: AuthUser, action: PermissionAction, requestedBranchUnitId?: number) {
    if (!user.companyId) throw new BadRequestException('Select an active company first.');
    const companyId = user.companyId;
    await this.core.assertCompanyAccess(user, companyId);
    const hasReservedRoleAccess =
      user.role === AppRole.SUPER_ADMIN ||
      (user.companyId === companyId &&
        user.membershipStatus === MembershipStatus.ACTIVE &&
        (user.role === AppRole.ADMIN || user.membershipRole === MembershipRole.ADMIN));
    if (!hasReservedRoleAccess && !user.permissions.includes(`${ModuleCode}:${action}`)) {
      throw new ForbiddenException('You do not have permission to manage bank deposits.');
    }
    const branch = await this.core.findFirstCompanyUnit({
      where: {
        companyId: user.companyId,
        isActive: true,
        ...(requestedBranchUnitId ? { id: requestedBranchUnitId } : {}),
        type: { in: [CompanyUnitType.HEAD_OFFICE, CompanyUnitType.BRANCH, CompanyUnitType.SATELLITE] },
      },
      orderBy: [{ type: 'asc' }, { name: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    if (!branch) throw new BadRequestException('Select an active branch.');
    return { companyId, branchUnitId: branch.id };
  }

  private getPermissions(user: AuthUser, companyId: number) {
    const hasReservedRoleAccess =
      user.role === AppRole.SUPER_ADMIN ||
      (user.companyId === companyId &&
        user.membershipStatus === MembershipStatus.ACTIVE &&
        (user.role === AppRole.ADMIN || user.membershipRole === MembershipRole.ADMIN));
    const can = (action: PermissionAction) => hasReservedRoleAccess || (user.companyId === companyId && user.permissions.includes(`${ModuleCode}:${action}`));
    return {
      canView: can(PermissionAction.VIEW),
      canCreate: can(PermissionAction.CREATE),
      canUpdate: can(PermissionAction.UPDATE),
      canPost: can(PermissionAction.UPDATE),
    };
  }
}
