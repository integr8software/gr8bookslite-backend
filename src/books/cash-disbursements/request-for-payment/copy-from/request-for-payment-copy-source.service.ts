import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma, RequestForPaymentStatus } from '#gr8neo/prisma/books';
import { DefaultPage } from '../../../../common/constants/pagination.constant';
import { PermissionAction } from '../../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../../common/utils/id.util';
import { roundMoney } from '../../../../common/utils/money.util';
import { getActiveCompanyId } from '../../../../common/utils/module-access.util';
import { canAccessModuleAction } from '../../../../common/utils/module-permissions.util';
import { cleanOptional } from '../../../../common/utils/string-normalization.util';
import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { parsePaymentVoucherLineSource } from '../../cash-voucher/utils/payment-voucher-source';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import {
  getRequestForPaymentLineConsumption,
  summarizeRequestForPaymentBalance,
  type RequestForPaymentConsumerType,
} from '../utils/request-for-payment-balance.util';
import { getAllowedVoucherTypes } from '../utils/request-for-payment-voucher-rules.util';
import { GetRequestForPaymentVoucherCandidatesQueryDto } from './dto/get-request-for-payment-voucher-candidates-query.dto';
import type { RequestForPaymentVoucherCandidatesResponseDto } from './dto/request-for-payment-voucher-candidate-response.dto';

/** Display label of the Request for Payment Copy From source. */
export const RequestForPaymentCopySourceLabel = 'Request for Payment';

const RequestForPaymentModuleCode = 'RFP';
const RequestForPaymentAllocationLockNamespace = 7095n;
const VoucherModuleCodes: Record<RequestForPaymentConsumerType, string> = { CV: 'CV', DV: 'DV', PCV: 'PCV' };
const VoucherNames: Record<RequestForPaymentConsumerType, string> = { CV: 'Cash Voucher', DV: 'Disbursement Voucher', PCV: 'Petty Cash Voucher' };
const DefaultCandidateLimit = 50;

type PrismaClientLike = BooksPrismaService['persistence'] | Prisma.TransactionClient;

/** A voucher line that pays one Request for Payment line. */
export type RequestForPaymentVoucherLine = { requestForPaymentDetailId: bigint; amount: number; lineNumber?: number };

/** CV/DV detail input: the copied RFP line is the typed requestForPaymentDetailId. */
export type PaymentVoucherCopiedLine = {
  lineNumber?: number;
  requestForPaymentDetailId?: string | null;
  netPayableAmount?: number | Prisma.Decimal | null;
  debit?: number | Prisma.Decimal | null;
  grossAmount?: number | Prisma.Decimal | null;
};

export type ValidateRequestForPaymentLinesInput = {
  companyId: number;
  voucherType: RequestForPaymentConsumerType;
  currentTargetId?: bigint | null;
  partyId?: bigint | null;
  /** Payee code, compared when either side has no party id. */
  partyCode?: string | null;
  currencyCode?: string | null;
  lines: RequestForPaymentVoucherLine[];
};

const CandidateInclude = {
  paymentType: { select: { classification: true } },
  details: { orderBy: { lineNumber: 'asc' } },
} satisfies Prisma.RequestForPaymentInclude;

/**
 * Request for Payment as a payment source for Cash, Disbursement and Petty Cash Vouchers.
 * Balances follow the APV pattern (allocation rows, advisory lock, current voucher excluded):
 * - only APPROVED requests can be paid;
 * - CV/DV must be a voucher type the request allows (Payment Method + Allow Partial Payments);
 *   Petty Cash Vouchers are allowed whatever the type rule says;
 * - without Allow Partial Payments one voucher must pay every line in full;
 * - the request is CLOSED once posted vouchers pay it, and APPROVED again when they no longer do.
 */
@Injectable()
export class RequestForPaymentCopySourceService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  async findCandidates(user: AuthUser, query: GetRequestForPaymentVoucherCandidatesQueryDto): Promise<RequestForPaymentVoucherCandidatesResponseDto> {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    this.ensureCanCopy(user, companyId, query.voucherType);

    const page = query.page ?? DefaultPage;
    const limit = query.limit ?? DefaultCandidateLimit;
    const search = cleanOptional(query.search);
    const partyId = query.partyId ? parsePositiveBigIntId(query.partyId, 'partyId') : null;
    const requestForPaymentId = query.requestForPaymentId ? parsePositiveBigIntId(query.requestForPaymentId, 'requestForPaymentId') : null;
    const currentTargetId = query.currentTargetId ? parsePositiveBigIntId(query.currentTargetId, 'currentTargetId') : null;
    const where: Prisma.RequestForPaymentWhereInput = {
      companyId,
      deletedAt: null,
      status: RequestForPaymentStatus.APPROVED,
      ...(query.branchUnitId ? { branchUnitId: query.branchUnitId } : {}),
      ...(partyId ? { partyId } : {}),
      ...(requestForPaymentId ? { id: requestForPaymentId } : {}),
      ...(search
        ? {
            OR: ['transactionNo', 'partyCodeSnapshot', 'partyNameSnapshot', 'paymentTypeNameSnapshot', 'remarks'].map((field) => ({
              [field]: { contains: search, mode: 'insensitive' },
            })),
          }
        : {}),
    };
    // shortcut: voucher type, balance and partial rule are computed, so filtering and paging run in memory; move into SQL if approved RFPs grow large.
    const records = await this.prisma.requestForPayment.findMany({
      where,
      include: CandidateInclude,
      orderBy: [{ documentDate: 'desc' }, { id: 'desc' }],
    });
    const consumption = await getRequestForPaymentLineConsumption(
      this.prisma,
      companyId,
      records.map((record) => record.id),
      currentTargetId ? { type: query.voucherType, id: currentTargetId } : undefined,
    );

    const candidates = records.flatMap((record) => {
      const allowedVoucherTypes = getAllowedVoucherTypes({
        allowPartialPayments: record.allowPartialPayments,
        paymentTypeClassification: record.paymentType?.classification ?? null,
      });
      const balance = summarizeRequestForPaymentBalance(record.details, consumption);
      if (!allowedVoucherTypes.includes(query.voucherType) || balance.balanceAmount <= 0) return [];
      // Without partial payments the request is offered only while no other voucher has taken any of it.
      if (!record.allowPartialPayments && balance.reservedAmount > 0) return [];
      return [
        {
          id: record.id.toString(),
          source: RequestForPaymentCopySourceLabel,
          sourceNo: record.transactionNo,
          transactionNo: record.transactionNo,
          documentDate: record.documentDate.toISOString().slice(0, 10),
          dateNeeded: record.dateNeeded.toISOString(),
          branchUnitId: record.branchUnitId,
          partyId: record.partyId?.toString() ?? null,
          partyCode: record.partyCodeSnapshot,
          partyName: record.partyNameSnapshot,
          paymentTypeId: record.paymentTypeId?.toString() ?? null,
          paymentTypeName: record.paymentTypeNameSnapshot,
          paymentTypeClassification: record.paymentType?.classification ?? null,
          allowPartialPayments: record.allowPartialPayments,
          allowedVoucherTypes,
          bankId: record.bankId?.toString() ?? null,
          bankName: record.bankNameSnapshot,
          bankAccountNo: record.bankAccountNoSnapshot,
          toBank: record.toBankSnapshot,
          toAccountNo: record.toAccountNoSnapshot,
          responsibilityCenterId: record.responsibilityCenterId?.toString() ?? null,
          responsibilityCenter: record.responsibilityCenterSnapshot,
          projectId: record.projectId?.toString() ?? null,
          projectCode: record.projectCodeSnapshot,
          projectName: record.projectNameSnapshot,
          currency: record.currencyCode,
          exchangeRate: Number(record.exchangeRate),
          remarks: record.remarks,
          amount: balance.totalAmount,
          reservedAmount: balance.reservedAmount,
          paidAmount: balance.paidAmount,
          availableAmount: balance.balanceAmount,
          details: record.details.map((detail) => ({
            id: detail.id.toString(),
            lineNumber: detail.lineNumber,
            date: detail.date?.toISOString().slice(0, 10) ?? null,
            particulars: detail.particulars,
            partyId: detail.partyId?.toString() ?? null,
            supplierCode: detail.partyCodeSnapshot,
            supplierName: detail.partyNameSnapshot,
            responsibilityCenterId: detail.responsibilityCenterId?.toString() ?? null,
            responsibilityCenterCode: detail.responsibilityCenterCodeSnapshot,
            responsibilityCenter: detail.responsibilityCenterSnapshot,
            disbursementTypeId: detail.disbursementTypeId?.toString() ?? null,
            disbursementType: detail.disbursementTypeSnapshot,
            accountId: detail.disbursementAccountId?.toString() ?? null,
            accountCode: detail.accountCodeSnapshot,
            accountTitle: detail.accountTitleSnapshot,
            vatTypeId: detail.vatTypeId,
            vatType: detail.vatTypeSnapshot,
            vatPercent: Number(detail.vatPercent),
            vatAmount: Number(detail.vatAmount),
            netOfVatAmount: Number(detail.netOfVatAmount),
            atcId: detail.atcId,
            atcCode: detail.atcSnapshot,
            atcTreatment: detail.atcTreatment,
            atcRate: Number(detail.atcRate),
            atcAmount: Number(detail.atcAmount),
            amount: Number(detail.amount),
            grossAmount: Number(detail.grossAmount),
            netPayableAmount: Number(detail.netPayableAmount),
            availableAmount: balance.lines.get(detail.id.toString())?.available ?? 0,
          })),
        },
      ];
    });

    const total = candidates.length;
    return {
      records: candidates.slice((page - 1) * limit, page * limit),
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  /** CV/DV entry point: validates the lines that copy a Request for Payment line (requestForPaymentDetailId). */
  async validateCopiedDetails(
    tx: Prisma.TransactionClient,
    input: Omit<ValidateRequestForPaymentLinesInput, 'lines' | 'voucherType'> & {
      voucherType: 'CV' | 'DV';
      details?: PaymentVoucherCopiedLine[];
    },
  ) {
    const lines = getPaymentVoucherRequestForPaymentLines(input.details);
    if (lines.length === 0) return;
    await this.validateLines(tx, { ...input, lines });
  }

  async validateLines(tx: Prisma.TransactionClient, input: ValidateRequestForPaymentLinesInput) {
    const requestedByLine = new Map<string, number>();
    for (const line of input.lines) {
      if (!(line.amount > 0)) continue;
      const key = line.requestForPaymentDetailId.toString();
      requestedByLine.set(key, roundMoney((requestedByLine.get(key) ?? 0) + line.amount));
    }
    if (requestedByLine.size === 0) return;

    const sourceLines = await tx.requestForPaymentDetail.findMany({
      where: { id: { in: [...requestedByLine.keys()].map((id) => BigInt(id)) }, companyId: input.companyId },
      select: { id: true, requestForPaymentId: true },
    });
    if (sourceLines.length !== requestedByLine.size) throw new BadRequestException('One or more Request for Payment lines were not found.');

    const requestIds = [...new Set(sourceLines.map((line) => line.requestForPaymentId.toString()))]
      .map((id) => BigInt(id))
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (const requestId of requestIds) await this.lock(tx, requestId);

    const requests = await tx.requestForPayment.findMany({
      where: { id: { in: requestIds }, companyId: input.companyId, deletedAt: null },
      include: CandidateInclude,
    });
    if (requests.length !== requestIds.length) throw new BadRequestException('One or more Requests for Payment were not found.');
    const consumption = await getRequestForPaymentLineConsumption(
      tx,
      input.companyId,
      requestIds,
      input.currentTargetId ? { type: input.voucherType, id: input.currentTargetId } : undefined,
    );

    for (const request of requests) {
      if (request.status !== RequestForPaymentStatus.APPROVED) {
        throw new BadRequestException(`Request for Payment ${request.transactionNo} must be Approved before it can be paid.`);
      }
      if (input.voucherType !== 'PCV') {
        const allowed = getAllowedVoucherTypes({
          allowPartialPayments: request.allowPartialPayments,
          paymentTypeClassification: request.paymentType?.classification ?? null,
        });
        if (!allowed.includes(input.voucherType)) {
          throw new BadRequestException(
            `Request for Payment ${request.transactionNo} is paid by ${allowed.map((type) => VoucherNames[type]).join(' or ')}, not ${VoucherNames[input.voucherType]}.`,
          );
        }
      }
      const payeeDiffers =
        input.partyId && request.partyId
          ? input.partyId !== request.partyId
          : Boolean(input.partyCode && request.partyCodeSnapshot && input.partyCode.trim().toUpperCase() !== request.partyCodeSnapshot.trim().toUpperCase());
      if (payeeDiffers) {
        throw new BadRequestException(`Request for Payment ${request.transactionNo} belongs to a different payee.`);
      }
      if (input.currencyCode && request.currencyCode.trim().toUpperCase() !== input.currencyCode.trim().toUpperCase()) {
        throw new BadRequestException(`Request for Payment ${request.transactionNo} uses ${request.currencyCode}, not ${input.currencyCode}.`);
      }

      const balance = summarizeRequestForPaymentBalance(request.details, consumption);
      for (const detail of request.details) {
        const requested = requestedByLine.get(detail.id.toString());
        if (requested === undefined) continue;
        const available = balance.lines.get(detail.id.toString())?.available ?? 0;
        if (requested > available) {
          throw new BadRequestException(
            `Amount exceeds the remaining balance of Request for Payment ${request.transactionNo} line ${detail.lineNumber} (${available.toFixed(2)} left).`,
          );
        }
      }
      if (!request.allowPartialPayments) {
        const paysEveryLineInFull =
          balance.reservedAmount === 0 &&
          request.details.every((detail) => {
            const amount = roundMoney(Number(detail.netPayableAmount));
            return amount <= 0 || roundMoney(requestedByLine.get(detail.id.toString()) ?? 0) === amount;
          });
        if (!paysEveryLineInFull) {
          throw new BadRequestException(
            `Request for Payment ${request.transactionNo} must be paid in full by one voucher. Turn on Allow Partial Payments to pay it in parts.`,
          );
        }
      }
    }
  }

  /** Re-evaluates CLOSED/APPROVED for every request the voucher pays (and any it paid before). */
  async syncForVoucher(tx: Prisma.TransactionClient, type: RequestForPaymentConsumerType, voucherId: bigint, alsoRequestIds: bigint[] = []) {
    const requestIds = new Set<string>(alsoRequestIds.map((id) => id.toString()));
    for (const id of await this.findRequestIdsForVoucher(tx, type, voucherId)) requestIds.add(id.toString());
    for (const id of requestIds) await this.syncRequestForPaymentStatus(tx, BigInt(id));
  }

  async findRequestIdsForVoucher(tx: PrismaClientLike, type: RequestForPaymentConsumerType, voucherId: bigint): Promise<bigint[]> {
    const rows =
      type === 'CV'
        ? await tx.cashVoucherDetail.findMany({
            where: { cvId: voucherId, requestForPaymentDetailId: { not: null } },
            select: { requestForPaymentDetail: { select: { requestForPaymentId: true } } },
          })
        : type === 'DV'
          ? await tx.disbursementVoucherDetail.findMany({
              where: { dvId: voucherId, requestForPaymentDetailId: { not: null } },
              select: { requestForPaymentDetail: { select: { requestForPaymentId: true } } },
            })
          : await tx.pettyCashVoucherDetail.findMany({
              where: { pcvId: voucherId, requestForPaymentDetailId: { not: null } },
              select: { requestForPaymentDetail: { select: { requestForPaymentId: true } } },
            });
    return [...new Set(rows.map((row) => row.requestForPaymentDetail?.requestForPaymentId?.toString()).filter((id): id is string => Boolean(id)))].map((id) =>
      BigInt(id),
    );
  }

  /** CLOSED when posted vouchers pay the whole request; back to APPROVED when they no longer do. */
  async syncRequestForPaymentStatus(tx: Prisma.TransactionClient, requestForPaymentId: bigint) {
    const request = await tx.requestForPayment.findFirst({
      where: { id: requestForPaymentId, deletedAt: null },
      select: { id: true, companyId: true, status: true, details: { select: { id: true, netPayableAmount: true } } },
    });
    if (!request || (request.status !== RequestForPaymentStatus.APPROVED && request.status !== RequestForPaymentStatus.CLOSED)) return;
    const balance = summarizeRequestForPaymentBalance(request.details, await getRequestForPaymentLineConsumption(tx, request.companyId, [request.id]));
    const fullyPaid = balance.totalAmount > 0 && balance.paidAmount >= balance.totalAmount;
    const status = fullyPaid ? RequestForPaymentStatus.CLOSED : RequestForPaymentStatus.APPROVED;
    if (status !== request.status) await tx.requestForPayment.update({ where: { id: request.id }, data: { status } });
  }

  private async lock(tx: Prisma.TransactionClient, requestForPaymentId: bigint) {
    await lockRequestForPayment(tx, requestForPaymentId);
  }

  private ensureCanCopy(user: AuthUser, companyId: number, voucherType: RequestForPaymentConsumerType) {
    const voucherModule = VoucherModuleCodes[voucherType];
    if (
      canAccessModuleAction(user, companyId, RequestForPaymentModuleCode, PermissionAction.VIEW) ||
      canAccessModuleAction(user, companyId, voucherModule, PermissionAction.CREATE) ||
      canAccessModuleAction(user, companyId, voucherModule, PermissionAction.UPDATE)
    ) {
      return;
    }
    throw new ForbiddenException('You do not have permission to pay Requests for Payment.');
  }
}

/** A saved CV/DV detail as the RFP validation reads it (header-only updates and status changes re-check stored lines). */
export function toPaymentVoucherCopiedLines(
  details: { lineNumber: number; requestForPaymentDetailId: bigint | null; netPayableAmount: Prisma.Decimal; debit: Prisma.Decimal }[],
): PaymentVoucherCopiedLine[] {
  return details.map((detail) => ({
    lineNumber: detail.lineNumber,
    requestForPaymentDetailId: detail.requestForPaymentDetailId?.toString() ?? null,
    netPayableAmount: detail.netPayableAmount,
    debit: detail.debit,
  }));
}

/** Transaction-scoped advisory lock on one Request for Payment's balance (vouchers and RFP status changes). */
export async function lockRequestForPayment(tx: Prisma.TransactionClient, requestForPaymentId: bigint) {
  const lockKey = (RequestForPaymentAllocationLockNamespace << 32n) + requestForPaymentId;
  await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(${lockKey})`);
}

/** RFP lines a Cash or Disbursement Voucher pays, with the amount each takes (net payable first). */
export function getPaymentVoucherRequestForPaymentLines(details: PaymentVoucherCopiedLine[] = []): RequestForPaymentVoucherLine[] {
  return details.flatMap((line, index) => {
    const requestForPaymentDetailId = parsePaymentVoucherLineSource({ requestForPaymentDetailId: line.requestForPaymentDetailId }).requestForPaymentDetailId;
    if (!requestForPaymentDetailId) return [];
    // Same amount CV/DV store as the line's netPayableAmount, so validation and the reservation agree.
    const amount = roundMoney(Number(line.netPayableAmount || line.debit || 0));
    return amount > 0 ? [{ requestForPaymentDetailId, amount, lineNumber: line.lineNumber || index + 1 }] : [];
  });
}
