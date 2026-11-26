import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import {
  AccountsPayableVoucherStatus,
  CashVoucherStatus,
  DisbursementVoucherStatus,
  PettyCashVoucherStatus,
  Prisma,
  RequestForPaymentStatus,
} from '#gr8neo/prisma/books';
import { DefaultLimit, DefaultPage } from '../../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { getCopiedDetailAmount, getCopiedDetailPayableAmount } from '../../../../common/utils/copy-from.util';
import { toDateValue } from '../../../../common/utils/date.util';
import { parsePositiveBigIntId } from '../../../../common/utils/id.util';
import { roundMoney } from '../../../../common/utils/money.util';
import { getActiveCompanyId } from '../../../../common/utils/module-access.util';
import { canAccessModuleAction } from '../../../../common/utils/module-permissions.util';
import { cleanOptional } from '../../../../common/utils/string-normalization.util';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import type { AccountsPayableVoucherCopyFromTarget } from './dto/get-accounts-payable-voucher-copy-from-candidates-query.dto';
import { GetAccountsPayableVoucherCopyFromCandidatesQueryDto } from './dto/get-accounts-payable-voucher-copy-from-candidates-query.dto';

export const AccountsPayableVoucherCopySourceLabel = 'Accounts Payable Voucher';

const AccountsPayableVoucherModuleCode = 'APV';
const AccountsPayableVoucherAllocationLockNamespace = 7091n;
const ActiveCashVoucherStatuses = [CashVoucherStatus.DRAFT, CashVoucherStatus.FOR_APPROVAL, CashVoucherStatus.POSTED];
const ActiveDisbursementVoucherStatuses = [DisbursementVoucherStatus.DRAFT, DisbursementVoucherStatus.FOR_APPROVAL, DisbursementVoucherStatus.POSTED];
const ActivePettyCashVoucherStatuses = [
  PettyCashVoucherStatus.DRAFT,
  PettyCashVoucherStatus.FOR_APPROVAL,
  PettyCashVoucherStatus.SAVED,
  PettyCashVoucherStatus.CLOSED,
];
const InactiveRequestForPaymentStatuses = [RequestForPaymentStatus.CANCELLED, RequestForPaymentStatus.DISAPPROVED];
const CopyableAccountsPayableVoucherStatuses: AccountsPayableVoucherStatus[] = [AccountsPayableVoucherStatus.POSTED];

type PrismaWriteClient = BooksPrismaService['persistence'] | Prisma.TransactionClient;

type CopiedDetailInput = {
  accountName?: string | null;
  accountTitle?: string | null;
  amount?: number | Prisma.Decimal;
  credit?: number | Prisma.Decimal;
  debit?: number | Prisma.Decimal;
  disburseAmount?: number | Prisma.Decimal;
  netPayableAmount?: number | Prisma.Decimal;
  grossAmount?: number | Prisma.Decimal;
  id?: string | bigint | null;
  refId?: string | null;
  referenceId?: string | null;
};

type ValidateCopiedDetailsInput = {
  branchUnitId: number | null;
  companyId: number;
  currencyCode: string;
  currentTargetId?: bigint;
  details?: CopiedDetailInput[];
  partyCode: string;
  partyId?: bigint | null;
  referenceModule?: string | null;
  target: AccountsPayableVoucherCopyFromTarget;
};

@Injectable()
export class AccountsPayableVoucherCopySourceService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  async findCandidates(user: AuthUser, query: GetAccountsPayableVoucherCopyFromCandidatesQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    this.ensureCanReadAccountsPayableVoucher(user, companyId);

    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;
    const search = cleanOptional(query.search);
    const partyCode = cleanOptional(query.partyCode);
    const partyName = cleanOptional(query.partyName);
    const partyId = query.partyId ? parsePositiveBigIntId(query.partyId, 'partyId') : null;
    const branchUnitId = query.branchUnitId;
    const where: Prisma.AccountsPayableVoucherWhereInput = {
      companyId,
      deletedAt: null,
      status: { in: CopyableAccountsPayableVoucherStatuses },
      ...(branchUnitId ? { branchUnitId } : {}),
      ...(partyId
        ? { partyId }
        : partyName
          ? { partyNameSnapshot: { equals: partyName, mode: 'insensitive' } }
          : partyCode
            ? { partyCodeSnapshot: { equals: partyCode, mode: 'insensitive' } }
            : {}),
      ...(search
        ? {
            OR: [
              { transactionNo: { contains: search, mode: 'insensitive' } },
              { referenceNo: { contains: search, mode: 'insensitive' } },
              { partyCodeSnapshot: { contains: search, mode: 'insensitive' } },
              { partyNameSnapshot: { contains: search, mode: 'insensitive' } },
              { remarks: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [records, total] = await Promise.all([
      this.prisma.accountsPayableVoucher.findMany({
        where,
        include: {
          creditAccount: true,
          details: {
            orderBy: { lineNumber: 'asc' },
          },
        },
        orderBy: [{ documentDate: 'desc' }, { apvId: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.accountsPayableVoucher.count({ where }),
    ]);

    const consumedAmounts = await getAccountsPayableVoucherConsumedAmounts(
      this.prisma,
      companyId,
      records.map((record) => record.apvId),
    );

    const candidates = records
      .map((record) => {
        const consumedGrossAmount = consumedAmounts.gross.get(record.apvId.toString()) ?? 0;
        const consumedAmount = consumedAmounts.payable.get(record.apvId.toString()) ?? 0;
        const detailAmount = roundMoney(record.details.reduce((sum, detail) => sum + Number(detail.grossAmount), 0));
        const detailPayable = roundMoney(record.details.reduce((sum, detail) => sum + Number(detail.totalAmountDue), 0));
        const headerAmount = roundMoney(Number(record.amount));
        const amount = detailAmount > 0 ? detailAmount : headerAmount;
        const totalPayable = detailPayable > 0 ? detailPayable : headerAmount;
        const availableGrossAmount = roundMoney(amount - consumedGrossAmount);
        const availableAmount = roundMoney(totalPayable - consumedAmount);

        return {
          amount,
          availableAmount,
          availableGrossAmount,
          branchUnitId: record.branchUnitId,
          consumedAmount,
          consumedGrossAmount,
          creditAccountCode: record.creditAccount.accountCode,
          creditAccountId: record.creditAccountId.toString(),
          creditAccountTitle: record.creditAccount.accountTitle,
          currency: record.currencyCode,
          documentDate: toDateValue(record.documentDate),
          exchangeRate: Number(record.exchangeRate),
          id: record.apvId.toString(),
          partyCode: record.partyCodeSnapshot,
          partyId: record.partyId?.toString() ?? null,
          partyName: record.partyNameSnapshot,
          projectCode: record.projectCode,
          projectName: record.projectName,
          referenceNo: record.referenceNo,
          remarks: record.remarks,
          details: record.details.map((detail) => ({
            // Copy targets allocate against the gross; the entered amount is exposed separately.
            amount: Number(detail.grossAmount),
            enteredAmount: Number(detail.amount),
            atc: detail.atc,
            atcAmount: Number(detail.atcAmount),
            atcRate: Number(detail.atcPercent),
            expenseAccountCode: detail.expenseAccountCodeSnapshot,
            expenseAccountId: detail.expenseAccountId.toString(),
            expenseType: detail.expenseTypeSnapshot,
            id: detail.id.toString(),
            lineNumber: detail.lineNumber,
            netOfVatAmount: Number(detail.netAmount),
            particulars: detail.particulars,
            partyCode: detail.partyCodeSnapshot,
            partyName: detail.partyNameSnapshot,
            referenceNo: detail.referenceNo,
            responsibilityCenter: detail.responsibilityCenterSnapshot,
            responsibilityCenterId: detail.responsibilityCenterId?.toString() ?? null,
            totalAmountDue: Number(detail.totalAmountDue),
            vat: detail.vat,
            vatAmount: Number(detail.vatAmount),
            vatPercent: Number(detail.vatPercent),
          })),
          source: AccountsPayableVoucherCopySourceLabel,
          sourceNo: record.transactionNo,
          totalPayable,
          transactionNo: record.transactionNo,
        };
      })
      .filter((record) => record.availableGrossAmount > 0 && record.availableAmount > 0);

    return {
      records: candidates,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async validateCopiedDetails(tx: Prisma.TransactionClient, input: ValidateCopiedDetailsInput) {
    if (cleanOptional(input.referenceModule) !== AccountsPayableVoucherCopySourceLabel) {
      return;
    }

    const allocations = this.getCopiedDetailAmounts(input.details);
    if (allocations.length === 0) {
      return;
    }

    if (!input.partyId && !input.partyCode) {
      throw new BadRequestException('Party is required when copying from Accounts Payable Voucher.');
    }

    const legacyApvIds = allocations.filter((allocation) => /^\d+$/.test(allocation.reference)).map((allocation) => BigInt(allocation.reference));
    const transactionNos = allocations
      .filter((allocation) => !/^\d+$/.test(allocation.reference))
      .map((allocation) => parseAccountsPayableVoucherReference(allocation.reference));
    const resolvedSources = await tx.accountsPayableVoucher.findMany({
      where: {
        companyId: input.companyId,
        deletedAt: null,
        ...(input.branchUnitId ? { branchUnitId: input.branchUnitId } : {}),
        OR: [
          ...(legacyApvIds.length > 0 ? [{ apvId: { in: legacyApvIds } }] : []),
          ...(transactionNos.length > 0 ? [{ transactionNo: { in: transactionNos } }] : []),
        ],
      },
      select: { apvId: true, transactionNo: true },
    });
    const apvIds = [...new Set(resolvedSources.map((source) => source.apvId.toString()))];
    for (const apvId of apvIds) {
      await lockAccountsPayableVoucherAllocation(tx, BigInt(apvId));
    }

    const apvs = await tx.accountsPayableVoucher.findMany({
      where: {
        apvId: { in: apvIds.map((apvId) => BigInt(apvId)) },
        companyId: input.companyId,
        deletedAt: null,
      },
      select: {
        amount: true,
        apvId: true,
        branchUnitId: true,
        currencyCode: true,
        details: {
          select: { grossAmount: true, totalAmountDue: true },
        },
        partyCodeSnapshot: true,
        partyId: true,
        status: true,
        transactionNo: true,
      },
    });
    const apvsByReference = new Map(
      apvs.flatMap((apv) => [[apv.apvId.toString(), apv] as const, [formatAccountsPayableVoucherReference(apv.transactionNo), apv] as const]),
    );

    if (allocations.some((allocation) => !apvsByReference.has(allocation.reference))) {
      throw new BadRequestException('One or more Accounts Payable Vouchers were not found.');
    }

    const resolvedAllocations = new Map<string, { apv: (typeof apvs)[number]; grossAmount: number; payableAmount: number }>();
    for (const allocation of allocations) {
      const apv = apvsByReference.get(allocation.reference);
      if (!apv) {
        throw new BadRequestException('One or more Accounts Payable Vouchers were not found.');
      }

      const apvId = apv.apvId.toString();
      const current = resolvedAllocations.get(apvId) ?? { apv, grossAmount: 0, payableAmount: 0 };
      resolvedAllocations.set(apvId, {
        apv,
        grossAmount: roundMoney(current.grossAmount + allocation.grossAmount),
        payableAmount: roundMoney(current.payableAmount + allocation.payableAmount),
      });
    }

    const consumedAmounts = await getAccountsPayableVoucherConsumedAmounts(
      tx,
      input.companyId,
      apvs.map((apv) => apv.apvId),
      input.currentTargetId ? { target: input.target, id: input.currentTargetId } : undefined,
    );

    for (const allocation of resolvedAllocations.values()) {
      const { apv } = allocation;

      if (!CopyableAccountsPayableVoucherStatuses.includes(apv.status)) {
        throw new BadRequestException(`APV ${apv.transactionNo} is not available for voucher copying.`);
      }

      if (input.branchUnitId && apv.branchUnitId !== input.branchUnitId) {
        throw new BadRequestException(`APV ${apv.transactionNo} belongs to a different branch.`);
      }

      if (input.partyId && apv.partyId !== input.partyId) {
        throw new BadRequestException(`APV ${apv.transactionNo} belongs to a different party.`);
      }

      if (!input.partyId && input.partyCode && apv.partyCodeSnapshot.trim().toLowerCase() !== input.partyCode.trim().toLowerCase()) {
        throw new BadRequestException(`APV ${apv.transactionNo} belongs to a different party.`);
      }

      if (apv.currencyCode.trim().toUpperCase() !== input.currencyCode.trim().toUpperCase()) {
        throw new BadRequestException(`APV ${apv.transactionNo} uses ${apv.currencyCode}, not ${input.currencyCode}.`);
      }

      const apvId = apv.apvId.toString();
      const consumedGrossAmount = consumedAmounts.gross.get(apvId) ?? 0;
      const consumedAmount = consumedAmounts.payable.get(apvId) ?? 0;
      const detailGrossAmount = roundMoney(apv.details.reduce((sum, detail) => sum + Number(detail.grossAmount), 0));
      const detailPayableAmount = roundMoney(apv.details.reduce((sum, detail) => sum + Number(detail.totalAmountDue), 0));
      const headerAmount = roundMoney(Number(apv.amount));
      const sourceGrossAmount = detailGrossAmount > 0 ? detailGrossAmount : headerAmount;
      const sourcePayableAmount = detailPayableAmount > 0 ? detailPayableAmount : headerAmount;
      const availableGrossAmount = roundMoney(sourceGrossAmount - consumedGrossAmount);
      const availableAmount = roundMoney(sourcePayableAmount - consumedAmount);
      if (allocation.grossAmount > availableGrossAmount) {
        throw new BadRequestException(`APV ${apv.transactionNo} only has ${availableGrossAmount.toFixed(2)} gross amount remaining.`);
      }
      if (allocation.payableAmount > availableAmount) {
        throw new BadRequestException(`APV ${apv.transactionNo} only has ${availableAmount.toFixed(2)} payable amount remaining.`);
      }
    }
  }

  private getCopiedDetailAmounts(details: CopiedDetailInput[] = []) {
    const amountsByReference = new Map<string, { grossAmount: number; payableAmount: number }>();

    for (const detail of details) {
      if (isGeneratedTargetDetailRow(detail)) {
        continue;
      }

      const reference = cleanOptional(detail.referenceId) ?? cleanOptional(detail.refId);
      if (!reference) {
        continue;
      }

      const normalizedReference = /^\d+$/.test(reference)
        ? parsePositiveBigIntId(reference, 'detail referenceId').toString()
        : formatAccountsPayableVoucherReference(parseAccountsPayableVoucherReference(reference));
      const grossAmount = getCopiedDetailAmount(detail);
      const payableAmount = getCopiedDetailPayableAmount({
        ...detail,
        disburseAmount: detail.disburseAmount ?? detail.netPayableAmount,
      });
      if (grossAmount <= 0 && payableAmount <= 0) {
        continue;
      }

      const current = amountsByReference.get(normalizedReference) ?? { grossAmount: 0, payableAmount: 0 };
      amountsByReference.set(normalizedReference, {
        grossAmount: roundMoney(current.grossAmount + grossAmount),
        payableAmount: roundMoney(current.payableAmount + payableAmount),
      });
    }

    return [...amountsByReference].map(([reference, amounts]) => ({ reference, ...amounts }));
  }

  private ensureCanReadAccountsPayableVoucher(user: AuthUser, companyId: number) {
    if (
      canAccessModuleAction(user, companyId, AccountsPayableVoucherModuleCode, PermissionAction.VIEW) ||
      canAccessModuleAction(user, companyId, AccountsPayableVoucherModuleCode, PermissionAction.CREATE) ||
      canAccessModuleAction(user, companyId, AccountsPayableVoucherModuleCode, PermissionAction.UPDATE)
    ) {
      return;
    }

    throw new ForbiddenException('You do not have permission to prepare accounts payable vouchers.');
  }
}

function isGeneratedTargetDetailRow(detail: CopiedDetailInput): boolean {
  const generatedId = String(detail.id ?? '')
    .trim()
    .toLowerCase();
  const accountTitle = (detail.accountTitle ?? detail.accountName ?? '').trim().toLowerCase();
  const debit = Number(detail.debit || 0);
  const credit = Number(detail.credit || 0);

  if (generatedId.startsWith('auto-')) {
    return true;
  }

  if (
    accountTitle === 'input vat' ||
    accountTitle === 'expanded withholding tax' ||
    accountTitle === 'cash on hand' ||
    accountTitle === 'cash in bank' ||
    accountTitle.startsWith('cash in bank - ') ||
    accountTitle === 'check cashvoucher clearing' ||
    accountTitle === 'check disbursement clearing' ||
    accountTitle === 'online payment clearing'
  ) {
    return true;
  }

  return credit > 0 && debit <= 0;
}

function formatAccountsPayableVoucherReference(transactionNo: string) {
  return `APV:${transactionNo.trim()}`;
}

function parseAccountsPayableVoucherReference(reference: string) {
  const separatorIndex = reference.indexOf(':');
  const prefix = separatorIndex >= 0 ? reference.slice(0, separatorIndex).trim().toUpperCase() : '';
  const transactionNo = separatorIndex >= 0 ? reference.slice(separatorIndex + 1).trim() : '';

  if (prefix !== 'APV' || !transactionNo) {
    throw new BadRequestException('Accounts Payable Voucher detail Reference No must use APV:<transactionNo>.');
  }

  return transactionNo;
}

/** Serialises balance checks for one APV across Cash, Disbursement, Petty Cash Vouchers and Requests for Payment. */
export async function lockAccountsPayableVoucherAllocation(tx: Prisma.TransactionClient, apvId: bigint) {
  const lockKey = (AccountsPayableVoucherAllocationLockNamespace << 32n) + apvId;
  await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(${lockKey})`);
}

/** Document whose own earlier use of the APV is left out while it is being saved. */
export type AccountsPayableVoucherConsumer = {
  target: AccountsPayableVoucherCopyFromTarget | 'request-for-payment' | 'petty-cash-voucher';
  id: bigint;
};

/**
 * Amounts already taken from each APV (keyed by apvId): Cash and Disbursement Voucher allocations,
 * Request for Payment lines copied from the APV (any status except Cancelled/Disapproved) and
 * Petty Cash Voucher lines copied from it. Requests for Payment and Petty Cash Vouchers count
 * their copied amount; vouchers that later pay a Request for Payment allocate against the RFP
 * line, not the APV, so nothing is counted twice.
 */
export async function getAccountsPayableVoucherConsumedAmounts(
  tx: PrismaWriteClient,
  companyId: number,
  apvIds: bigint[],
  exclude?: AccountsPayableVoucherConsumer,
) {
  const consumedAmounts = {
    gross: new Map<string, number>(),
    payable: new Map<string, number>(),
  };
  if (apvIds.length === 0) {
    return consumedAmounts;
  }

  const excludeId = (target: AccountsPayableVoucherConsumer['target']) => (exclude?.target === target ? { id: { not: exclude.id } } : {});
  const sourceDetail = { apvId: { in: apvIds } };
  const [cashAllocations, disbursementAllocations, requestLines, pettyCashLines] = await Promise.all([
    tx.cashVoucherSourceAllocation.findMany({
      where: {
        sourceDetail,
        cashVoucherDetail: {
          companyId,
          voucher: { deletedAt: null, status: { in: ActiveCashVoucherStatuses }, ...excludeId('cash-voucher') },
        },
      },
      select: { amountApplied: true, sourceDetail: { select: { apvId: true } } },
    }),
    tx.disbursementVoucherSourceAllocation.findMany({
      where: {
        sourceDetail,
        disbursementVoucherDetail: {
          companyId,
          voucher: { deletedAt: null, status: { in: ActiveDisbursementVoucherStatuses }, ...excludeId('disbursement-voucher') },
        },
      },
      select: { amountApplied: true, sourceDetail: { select: { apvId: true } } },
    }),
    tx.requestForPaymentDetail.findMany({
      where: {
        companyId,
        accountsPayableVoucherId: { in: apvIds },
        requestForPayment: { deletedAt: null, status: { notIn: InactiveRequestForPaymentStatuses }, ...excludeId('request-for-payment') },
      },
      select: { amount: true, accountsPayableVoucherId: true },
    }),
    tx.pettyCashVoucherDetail.findMany({
      where: {
        companyId,
        accountsPayableVoucherId: { in: apvIds },
        pettyCashVoucher: { deletedAt: null, status: { in: ActivePettyCashVoucherStatuses }, ...excludeId('petty-cash-voucher') },
      },
      select: { netPayableAmount: true, accountsPayableVoucherId: true },
    }),
  ]);

  const add = (apvId: bigint | null | undefined, amount: Prisma.Decimal | number) => {
    if (!apvId) return;
    const key = apvId.toString();
    consumedAmounts.gross.set(key, roundMoney((consumedAmounts.gross.get(key) ?? 0) + Number(amount)));
    consumedAmounts.payable.set(key, roundMoney((consumedAmounts.payable.get(key) ?? 0) + Number(amount)));
  };
  for (const allocation of [...cashAllocations, ...disbursementAllocations]) add(allocation.sourceDetail?.apvId, allocation.amountApplied);
  for (const line of requestLines) add(line.accountsPayableVoucherId, line.amount);
  for (const line of pettyCashLines) add(line.accountsPayableVoucherId, line.netPayableAmount);

  return consumedAmounts;
}
