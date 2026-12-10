import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { BankDepositStatus, ChartAccountStatus, Prisma } from '#gr8neo/prisma/books';
import { AccessScopeLevel, MembershipRole, MembershipStatus } from '#gr8neo/prisma/core';
import { AppRole } from '../../../common/enums/app-role.enum';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CreateBankDepositDto } from './dto/bank-deposit.dto';
import { selectCashReceiptDebit } from './utils/bank-deposit-eligibility';

type Db = BooksPrismaService['persistence'] | Prisma.TransactionClient;
type SourceType = 'OR' | 'CR';
const bankDepositInclude = { bankAccount: { include: { coa: true } }, items: { include: { sourceAccount: true } } } as const;
type Candidate = {
  sourceType: SourceType;
  sourceId: string;
  sourceNo: string;
  date: string;
  party: string;
  currencyCode: string;
  exchangeRate: number;
  amount: number;
  sourceAccountId: string;
};

@Injectable()
export class BankDepositService {
  constructor(
    private readonly provider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}
  private get db() {
    return this.provider.persistence;
  }

  async banks(user: AuthUser) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    const rows = await this.db.bankAccount.findMany({
      where: { companyId, status: ChartAccountStatus.ACTIVE },
      orderBy: { bankName: 'asc' },
      select: { id: true, bankName: true, accountNumber: true, currencyCode: true },
    });
    return rows.map((bank) => ({ ...bank, id: bank.id.toString() }));
  }

  async list(user: AuthUser, branchUnitId: number) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    await this.assertBranch(user, companyId, branchUnitId);
    const rows = await this.db.bankDeposit.findMany({
      where: { companyId, branchUnitId },
      include: bankDepositInclude,
      orderBy: [{ depositDate: 'desc' }, { id: 'desc' }],
    });
    return rows.map((row) => this.map(row));
  }

  async one(user: AuthUser, id: string) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    const row = await this.db.bankDeposit.findFirst({ where: { id: parsePositiveBigIntId(id), companyId }, include: bankDepositInclude });
    if (!row) throw new NotFoundException('Bank deposit not found.');
    this.assertBranchAccess(user, row.branchUnitId);
    return this.map(row);
  }

  async availableReceipts(user: AuthUser, branchUnitId: number) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    await this.assertBranch(user, companyId, branchUnitId);
    return this.findCandidates(this.db, companyId, branchUnitId);
  }

  async create(user: AuthUser, dto: CreateBankDepositDto) {
    const companyId = await this.authorize(user, PermissionAction.CREATE);
    await this.assertBranch(user, companyId, dto.branchUnitId);
    const bankAccountId = parsePositiveBigIntId(dto.bankAccountId);
    const date = new Date(dto.depositDate);
    if (Number.isNaN(date.getTime())) throw new BadRequestException('A valid deposit date is required.');
    const selected = new Set(dto.sources.map((source) => `${source.sourceType}:${source.sourceId}`));
    if (selected.size !== dto.sources.length) throw new BadRequestException('A receipt can only appear once in a deposit.');

    try {
      const result = await this.db.$transaction(async (tx) => {
        const bank = await tx.bankAccount.findFirst({ where: { id: bankAccountId, companyId, status: ChartAccountStatus.ACTIVE } });
        if (!bank) throw new BadRequestException('Select an active company bank account.');
        const candidates = await this.findCandidates(tx, companyId, dto.branchUnitId, dto.sources);
        const chosen = dto.sources.map((source) =>
          candidates.find((candidate) => candidate.sourceType === source.sourceType && candidate.sourceId === source.sourceId),
        );
        if (chosen.some((candidate) => !candidate)) throw new ConflictException('A selected receipt is not available for deposit. Refresh and try again.');
        const items = chosen as Candidate[];
        if (items.some((item) => item.currencyCode !== items[0].currencyCode))
          throw new BadRequestException('All receipts in a deposit must use the same currency.');
        if (items.some((item) => item.exchangeRate !== items[0].exchangeRate))
          throw new BadRequestException('All receipts in a deposit must use the same exchange rate.');
        if (bank.currencyCode && bank.currencyCode !== items[0].currencyCode) throw new BadRequestException('Bank and receipt currencies must match.');
        if (items.some((item) => BigInt(item.sourceAccountId) === bank.coaId))
          throw new BadRequestException('The receipt is already recorded in the selected bank account.');
        const totalAmount = Math.round(items.reduce((sum, item) => sum + item.amount, 0) * 100) / 100;
        if (totalAmount <= 0) throw new BadRequestException('Deposit amount must be positive.');
        const created = await tx.bankDeposit.create({
          data: {
            companyId,
            branchUnitId: dto.branchUnitId,
            depositNo: `PENDING-${randomUUID()}`,
            depositDate: date,
            bankAccountId,
            depositSlipNo: dto.depositSlipNo?.trim() || null,
            remarks: dto.remarks?.trim() || null,
            currencyCode: items[0].currencyCode,
            exchangeRate: items[0].exchangeRate,
            totalAmount,
            createdByUserId: user.id,
            items: {
              create: items.map((item) => ({
                companyId,
                branchUnitId: dto.branchUnitId,
                sourceType: item.sourceType,
                sourceId: BigInt(item.sourceId),
                sourceNo: item.sourceNo,
                sourceAccountId: BigInt(item.sourceAccountId),
                amount: item.amount,
              })),
            },
          },
        });
        return tx.bankDeposit.update({
          where: { id: created.id },
          data: { depositNo: `BD-${created.id.toString().padStart(6, '0')}` },
          include: bankDepositInclude,
        });
      });
      return this.map(result);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new ConflictException('One of the selected receipts is already reserved by another deposit.');
      throw error;
    }
  }

  async post(user: AuthUser, id: string) {
    const companyId = await this.authorize(user, PermissionAction.UPDATE);
    const depositId = parsePositiveBigIntId(id);
    const result = await this.db.$transaction(async (tx) => {
      const row = await tx.bankDeposit.findFirst({
        where: { id: depositId, companyId },
        include: { bankAccount: { include: { coa: true } }, items: { include: { sourceAccount: true } } },
      });
      if (!row) throw new NotFoundException('Bank deposit not found.');
      this.assertBranchAccess(user, row.branchUnitId);
      if (row.status !== BankDepositStatus.DRAFT) throw new BadRequestException('Only a draft bank deposit can be posted.');
      if (!row.items.length || row.items.some((item) => item.releasedAt)) throw new ConflictException('Deposit receipts are no longer reserved.');
      const cashAccountIds = await this.cashAccountIds(tx, companyId);
      for (const item of row.items) {
        if (!cashAccountIds.has(item.sourceAccountId.toString())) throw new ConflictException('A receipt cash account changed. Refresh the deposit.');
        const receipt =
          item.sourceType === 'OR'
            ? await tx.officialReceipt.findFirst({ where: { id: item.sourceId, companyId, branchUnitId: row.branchUnitId, status: 'POSTED' } })
            : await tx.collectionReceipt.findFirst({ where: { id: item.sourceId, companyId, branchUnitId: row.branchUnitId, status: 'POSTED' } });
        if (!receipt) throw new ConflictException('A source receipt is no longer posted.');
        const journal = await tx.journalEntryHeader.findFirst({
          where: { companyId, branchUnitId: row.branchUnitId, referenceType: item.sourceType, referenceId: item.sourceId, status: 'Posted' },
          include: { details: true },
        });
        const cashDebit = selectCashReceiptDebit(journal?.details ?? [], cashAccountIds);
        if (
          cashDebit?.accountId !== item.sourceAccountId ||
          Math.round(cashDebit.amount * 100) !== Math.round(Number(item.amount) * 100) ||
          Number(journal?.exchangeRate) !== Number(row.exchangeRate)
        )
          throw new ConflictException('A source receipt amount or exchange rate changed. Refresh the deposit.');
      }
      const updatedCount = await tx.bankDeposit.updateMany({
        where: { id: depositId, companyId, status: BankDepositStatus.DRAFT },
        data: { status: BankDepositStatus.POSTED, postedAt: new Date(), postedByUserId: user.id },
      });
      if (updatedCount.count !== 1) throw new ConflictException('Bank deposit changed. Refresh and try again.');
      const lockKey = (9081n << 32n) + BigInt(companyId);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockKey})`;
      const latest = await tx.journalEntryHeader.aggregate({ where: { companyId }, _max: { jeno: true } });
      const jeno = (latest._max.jeno ?? 0n) + 1n;
      const total = Number(row.totalAmount);
      await tx.journalEntryHeader.create({
        data: {
          jeno,
          companyId,
          branchUnitId: row.branchUnitId,
          referenceType: 'BD',
          referenceId: row.id,
          referenceNo: row.depositNo,
          transactionDate: row.depositDate,
          currencyCode: row.currencyCode,
          exchangeRate: row.exchangeRate,
          remarks: row.remarks,
          totalDebit: total,
          totalCredit: total,
          status: 'Posted',
          details: {
            create: [
              {
                lineNumber: 1,
                accountId: row.bankAccount.coaId,
                accountCodeSnapshot: row.bankAccount.coa.accountCode,
                accountTitleSnapshot: row.bankAccount.coa.accountTitle,
                debit: total,
                credit: 0,
                refNo: row.depositSlipNo,
              },
              ...row.items.map((item, index) => ({
                lineNumber: index + 2,
                accountId: item.sourceAccountId,
                accountCodeSnapshot: item.sourceAccount.accountCode,
                accountTitleSnapshot: item.sourceAccount.accountTitle,
                debit: 0,
                credit: Number(item.amount),
                refNo: item.sourceNo,
              })),
            ],
          },
        },
      });
      return tx.bankDeposit.findUniqueOrThrow({ where: { id: depositId }, include: bankDepositInclude });
    });
    return this.map(result);
  }

  async cancel(user: AuthUser, id: string) {
    const companyId = await this.authorize(user, PermissionAction.CANCEL);
    const depositId = parsePositiveBigIntId(id);
    const result = await this.db.$transaction(async (tx) => {
      const row = await tx.bankDeposit.findFirst({ where: { id: depositId, companyId }, select: { branchUnitId: true } });
      if (!row) throw new NotFoundException('Bank deposit not found.');
      this.assertBranchAccess(user, row.branchUnitId);
      const updated = await tx.bankDeposit.updateMany({
        where: { id: depositId, companyId, status: BankDepositStatus.DRAFT },
        data: { status: BankDepositStatus.CANCELLED, cancelledAt: new Date(), cancelledByUserId: user.id },
      });
      if (updated.count !== 1) throw new BadRequestException('Only a draft bank deposit can be cancelled.');
      await tx.bankDepositItem.updateMany({ where: { bankDepositId: depositId, companyId, releasedAt: null }, data: { releasedAt: new Date() } });
      return tx.bankDeposit.findUniqueOrThrow({ where: { id: depositId }, include: bankDepositInclude });
    });
    return this.map(result);
  }

  private async findCandidates(db: Db, companyId: number, branchUnitId: number, sources?: CreateBankDepositDto['sources']): Promise<Candidate[]> {
    const cashIds = await this.cashAccountIds(db, companyId);
    const where = {
      companyId,
      branchUnitId,
      referenceType: { in: ['OR', 'CR'] },
      status: 'Posted',
      ...(sources ? { OR: sources.map((source) => ({ referenceType: source.sourceType, referenceId: parsePositiveBigIntId(source.sourceId) })) } : {}),
    };
    const headers: Prisma.JournalEntryHeaderGetPayload<{ include: { details: true } }>[] = [];
    if (sources) {
      headers.push(...(await db.journalEntryHeader.findMany({ where, include: { details: true } })));
    } else {
      let cursor: bigint | undefined;
      while (true) {
        const batch = await db.journalEntryHeader.findMany({
          where,
          include: { details: true },
          orderBy: [{ transactionDate: 'desc' }, { id: 'desc' }],
          take: 1000,
          ...(cursor === undefined ? {} : { cursor: { id: cursor }, skip: 1 }),
        });
        headers.push(...batch);
        if (batch.length < 1000) break;
        cursor = batch[batch.length - 1].id;
      }
    }
    const officialIds = headers.filter((header) => header.referenceType === 'OR').map((header) => header.referenceId);
    const collectionIds = headers.filter((header) => header.referenceType === 'CR').map((header) => header.referenceId);
    const [reserved, official, collection] = await Promise.all([
      db.bankDepositItem.findMany({ where: { companyId, branchUnitId, releasedAt: null }, select: { sourceType: true, sourceId: true } }),
      db.officialReceipt.findMany({
        where: { companyId, branchUnitId, id: { in: officialIds }, status: 'POSTED' },
        select: { id: true, transactionNo: true, documentDate: true, partyNameSnapshot: true, currencyCode: true },
      }),
      db.collectionReceipt.findMany({
        where: { companyId, branchUnitId, id: { in: collectionIds }, status: 'POSTED' },
        select: { id: true, transactionNo: true, documentDate: true, partyNameSnapshot: true, currencyCode: true },
      }),
    ]);
    const occupied = new Set(reserved.map((item) => `${item.sourceType}:${item.sourceId}`));
    const receiptMap = new Map<string, { transactionNo: string; documentDate: Date; partyNameSnapshot: string; currencyCode: string }>();
    for (const receipt of official) receiptMap.set(`OR:${receipt.id}`, receipt);
    for (const receipt of collection) receiptMap.set(`CR:${receipt.id}`, receipt);
    return headers.flatMap((header): Candidate[] => {
      const key = `${header.referenceType}:${header.referenceId}`;
      const receipt = receiptMap.get(key);
      if (!receipt || occupied.has(key)) return [];
      const cashDebit = selectCashReceiptDebit(header.details, cashIds);
      if (!cashDebit) return [];
      return [
        {
          sourceType: header.referenceType as SourceType,
          sourceId: header.referenceId.toString(),
          sourceNo: receipt.transactionNo,
          date: receipt.documentDate.toISOString().slice(0, 10),
          party: receipt.partyNameSnapshot,
          currencyCode: receipt.currencyCode,
          exchangeRate: Number(header.exchangeRate),
          amount: cashDebit.amount,
          sourceAccountId: cashDebit.accountId.toString(),
        },
      ];
    });
  }

  private async cashAccountIds(db: Db, companyId: number) {
    const mapping = await db.companyAccountMapping.findUnique({
      where: { companyId_moduleCode_accountRole: { companyId, moduleCode: 'BM', accountRole: 'CASH_ON_HAND_PARENT' } },
    });
    // Standard company COA seeding creates the Cash on Hand parent but does not
    // create a BM companyAccountMapping row. Preserve explicit mappings when present.
    const standardParent = mapping
      ? null
      : await db.chartAccount.findUnique({
          where: { companyId_accountCode: { companyId, accountCode: '1010101000' } },
          select: { id: true },
        });
    const parentId = mapping?.chartAccountId ?? standardParent?.id;
    if (!parentId) throw new BadRequestException('Cash on Hand account group is missing from Chart of Accounts.');
    const accounts = await db.chartAccount.findMany({
      where: { companyId, deletedAt: null },
      select: { id: true, parentAccountId: true, isPostingAccount: true, status: true },
    });
    const children = new Map<string, bigint[]>();
    const byId = new Map(accounts.map((account) => [account.id.toString(), account]));
    if (byId.get(parentId.toString())?.status !== ChartAccountStatus.ACTIVE) {
      throw new BadRequestException('Cash on Hand account group must be active in Chart of Accounts.');
    }
    for (const account of accounts) {
      const key = account.parentAccountId?.toString();
      if (key) children.set(key, [...(children.get(key) ?? []), account.id]);
    }
    const result = new Set<string>();
    const stack = [parentId];
    while (stack.length) {
      const id = stack.pop()!;
      const account = byId.get(id.toString());
      if (account?.isPostingAccount && account.status === ChartAccountStatus.ACTIVE) result.add(id.toString());
      stack.push(...(children.get(id.toString()) ?? []));
    }
    return result;
  }

  private async authorize(user: AuthUser, action: PermissionAction) {
    const companyId = user.companyId;
    if (!companyId) throw new BadRequestException('Select an active company first.');
    await this.core.assertCompanyAccess(user, companyId);
    const reserved =
      user.role === AppRole.SUPER_ADMIN ||
      (user.membershipStatus === MembershipStatus.ACTIVE && (user.role === AppRole.ADMIN || user.membershipRole === MembershipRole.ADMIN));
    if (!reserved && !user.permissions.includes(`BD:${action}`)) throw new ForbiddenException('You do not have permission to manage bank deposits.');
    return companyId;
  }

  private assertBranchAccess(user: AuthUser, branchUnitId: number) {
    const reserved =
      user.role === AppRole.SUPER_ADMIN ||
      (user.membershipStatus === MembershipStatus.ACTIVE && (user.role === AppRole.ADMIN || user.membershipRole === MembershipRole.ADMIN));
    if (!reserved && user.accessScope !== AccessScopeLevel.COMPANY && !user.userModules.byBranch.some((branch) => branch.branchUnitId === branchUnitId))
      throw new ForbiddenException('You do not have access to this branch.');
  }

  private async assertBranch(user: AuthUser, companyId: number, branchUnitId: number) {
    if (!Number.isSafeInteger(branchUnitId) || branchUnitId <= 0) throw new BadRequestException('Select a branch.');
    const branch = await this.core.findFirstCompanyUnit({ where: { id: branchUnitId, companyId, isActive: true }, select: { id: true } });
    if (!branch) throw new BadRequestException('Select an active company branch.');
    this.assertBranchAccess(user, branchUnitId);
  }

  private map(row: Prisma.BankDepositGetPayload<{ include: typeof bankDepositInclude }>) {
    return {
      id: row.id.toString(),
      depositNo: row.depositNo,
      depositDate: row.depositDate.toISOString().slice(0, 10),
      bankAccountId: row.bankAccountId.toString(),
      bankName: row.bankAccount.bankName,
      bankAccountNo: row.bankAccount.accountNumber,
      bankAccountCode: row.bankAccount.coa.accountCode,
      bankAccountTitle: row.bankAccount.coa.accountTitle,
      depositSlipNo: row.depositSlipNo,
      currencyCode: row.currencyCode,
      totalAmount: Number(row.totalAmount),
      remarks: row.remarks,
      status: row.status,
      branchUnitId: row.branchUnitId,
      createdAt: row.createdAt.toISOString(),
      items: row.items.map((item) => ({
        sourceType: item.sourceType,
        sourceId: item.sourceId.toString(),
        sourceNo: item.sourceNo,
        sourceAccountId: item.sourceAccountId.toString(),
        sourceAccountCode: item.sourceAccount.accountCode,
        sourceAccountTitle: item.sourceAccount.accountTitle,
        amount: Number(item.amount),
      })),
    };
  }
}
