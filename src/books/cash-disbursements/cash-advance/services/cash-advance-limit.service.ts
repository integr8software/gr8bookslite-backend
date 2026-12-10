import { BadRequestException, Injectable } from '@nestjs/common';
import { CashAdvanceStatus, Prisma } from '#gr8neo/prisma/books';
import { resolveSubmissionApproval } from '../../../system-administration/approval-management/utils/approval-rule-match.util';
import { CompanyCurrencyService } from '../../../../common/currency/company-currency.service';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { CashAdvanceSettlementService } from '../cash-advance-settlement.service';
import { CashAdvanceSettingsService, type CashAdvanceSettings } from '../settings/cash-advance-settings.service';
import {
  describeCashAdvanceLimitBlock,
  describeCashAdvanceLimitWarning,
  evaluateCashAdvanceLimits,
  isCashAdvanceOverLimit,
  toBaseCurrencyAmount,
  type CashAdvanceLimitEvaluation,
} from '../utils/cash-advance-limit.util';

type Db = BooksPrismaService['persistence'] | Prisma.TransactionClient;

/** Advisory-lock namespace serialising limit checks per (company, accountable employee). */
const CashAdvanceLimitLockNamespace = 7098;
const CashAdvanceModuleCode = 'CA';

export const CashAdvanceLimitErrorCodes = {
  exceeded: 'CASH_ADVANCE_LIMIT_EXCEEDED',
  acknowledgementRequired: 'CASH_ADVANCE_LIMIT_ACKNOWLEDGEMENT_REQUIRED',
  approvalWorkflowRequired: 'CASH_ADVANCE_LIMIT_APPROVAL_REQUIRED',
} as const;

/** Persisted on the Cash Advance at submission so approvers see what the submitter saw. */
export type CashAdvanceLimitEvaluationSnapshot = CashAdvanceLimitEvaluation & {
  evaluatedAt: string;
  overLimitSubmission: CashAdvanceSettings['overLimitSubmission'];
  flagged: boolean;
  acknowledgedByUserId: number | null;
  currencyCode: string;
  baseCurrencyCode: string;
  exchangeRate: string;
  partyCode: string;
  partyName: string;
};

export type CashAdvanceLimitRequest = {
  companyId: number;
  branchUnitId: number;
  partyCode: string;
  cashAdvanceTypeId?: string | bigint | null;
  /** Requested amount in the Cash Advance currency. */
  amount: Prisma.Decimal.Value;
  exchangeRate?: Prisma.Decimal.Value | null;
  currencyCode?: string | null;
  /** The Cash Advance being edited or resubmitted; excluded from utilization. */
  excludeId?: bigint;
  settings?: CashAdvanceSettings;
};

@Injectable()
export class CashAdvanceLimitService {
  constructor(
    private readonly books: BooksPrismaService,
    private readonly settings: CashAdvanceSettingsService,
    private readonly settlement: CashAdvanceSettlementService,
    private readonly currency: CompanyCurrencyService,
  ) {}

  /**
   * Utilization per active Cash Advance of the employee, in base currency:
   * FOR_APPROVAL counts the approved or requested amount; POSTED counts unreleased
   * commitment plus unsettled released balance. DRAFT, DISAPPROVED, CANCELLED, CLOSED
   * and deleted records do not count. Release moves commitment into released balance
   * and liquidation/refunds reduce it, so nothing is counted twice.
   */
  async resolve(db: Db, request: CashAdvanceLimitRequest, options: { lock?: boolean } = {}) {
    const { companyId, branchUnitId } = request;
    const settings = request.settings ?? (await this.settings.getCashAdvanceSettings(companyId, branchUnitId, db));
    const party = await db.party.findFirst({
      where: { companyId, partyCodeNo: request.partyCode.trim(), deletedAt: null },
      select: { id: true, partyCodeNo: true, partyName: true, firstName: true, middleName: true, lastName: true, suffixName: true, cashAdvanceLimit: true },
    });
    if (!party) {
      throw new BadRequestException(`Cash Advance limits cannot be checked: Advance Recipient ${request.partyCode} does not belong to this company.`);
    }
    if (options.lock) {
      // Serialise concurrent submissions for the same employee so each sees the other's reservation.
      await db.$executeRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(${CashAdvanceLimitLockNamespace}::int, hashtext(${`ca-limit:${companyId}:${party.id.toString()}`}))`,
      );
    }
    const typeId = request.cashAdvanceTypeId ? BigInt(request.cashAdvanceTypeId) : null;
    const type = typeId ? await db.cashAdvanceType.findFirst({ where: { id: typeId, companyId }, select: { id: true, name: true, limit: true } }) : null;
    if (typeId && !type) throw new BadRequestException('Cash Advance limits cannot be checked: select a Cash Advance Type of this company.');

    const activeRecords = await db.cashAdvance.findMany({
      where: {
        companyId,
        partyId: party.id,
        deletedAt: null,
        status: { in: [CashAdvanceStatus.FOR_APPROVAL, CashAdvanceStatus.POSTED] },
        ...(request.excludeId ? { id: { not: request.excludeId } } : {}),
      },
      select: {
        id: true,
        status: true,
        cashAdvanceTypeId: true,
        liquidationDueDate: true,
        liquidationDueAt: true,
        amount: true,
        approvedAmount: true,
        exchangeRate: true,
      },
    });
    const active = await Promise.all(
      activeRecords.map(async (cashAdvance) => {
        const requested = new Prisma.Decimal(cashAdvance.approvedAmount ?? cashAdvance.amount);
        const usage =
          cashAdvance.status !== CashAdvanceStatus.POSTED || requested.isZero()
            ? requested
            : await this.settlement.getLimitUsage(companyId, cashAdvance.id, db);
        return { cashAdvance, usage: toBaseCurrencyAmount(usage, cashAdvance.exchangeRate) };
      }),
    );
    const sum = (rows: typeof active) => rows.reduce((total, row) => total.plus(row.usage), new Prisma.Decimal(0));
    const employeeLimit = party.cashAdvanceLimit ?? (settings.defaultLimit === null ? null : new Prisma.Decimal(settings.defaultLimit));
    const requested = toBaseCurrencyAmount(request.amount, request.exchangeRate);
    const evaluation = evaluateCashAdvanceLimits({
      requested,
      employeeLimit,
      employeeUtilized: sum(active),
      typeLimit: type?.limit ?? null,
      typeUtilized: type ? sum(active.filter((row) => row.cashAdvance.cashAdvanceTypeId === type.id)) : new Prisma.Decimal(0),
      cashAdvanceTypeId: type?.id.toString() ?? null,
      cashAdvanceTypeName: type?.name ?? null,
    });
    const fullName = [party.firstName, party.middleName, party.lastName, party.suffixName].filter(Boolean).join(' ').trim();
    return { settings, party, partyName: party.partyName?.trim() || fullName || 'Unnamed employee', active, evaluation };
  }

  /** Read-only view for the form's limit summary (no lock, no request policy). */
  async getBalance(request: CashAdvanceLimitRequest) {
    const context = await this.resolve(this.books.persistence, request);
    return { ...context, baseCurrencyCode: await this.currency.getBaseCurrencyCode(request.companyId) };
  }

  /**
   * Enforces the request policy and both limits for a submission. Must run inside the
   * submission transaction: it locks the employee, then reads utilization.
   */
  async assertSubmission(
    tx: Prisma.TransactionClient,
    request: CashAdvanceLimitRequest & { approvalWorkflowActive: boolean; overLimitAcknowledged?: boolean; userId: number },
  ): Promise<CashAdvanceLimitEvaluationSnapshot> {
    const { settings, partyName, active, evaluation, party } = await this.resolve(tx, request, { lock: true });
    await this.assertRequestPolicy(tx, request.companyId, settings, partyName, active, request.amount);

    if (evaluation.result === 'NO_LIMIT' && active.length) {
      throw new BadRequestException(`${partyName} needs a Cash Advance limit before requesting another advance.`);
    }

    const baseCurrencyCode = await this.currency.getBaseCurrencyCode(request.companyId);
    const overLimit = isCashAdvanceOverLimit(evaluation);
    if (overLimit) {
      const body = (code: string, message: string) => ({ statusCode: 400, error: 'Bad Request', code, message, limitEvaluation: evaluation });
      if (settings.overLimitSubmission === 'BLOCK') {
        throw new BadRequestException(body(CashAdvanceLimitErrorCodes.exceeded, describeCashAdvanceLimitBlock(evaluation, baseCurrencyCode)));
      }
      if (!request.approvalWorkflowActive) {
        throw new BadRequestException(
          body(
            CashAdvanceLimitErrorCodes.approvalWorkflowRequired,
            `${describeCashAdvanceLimitBlock(evaluation, baseCurrencyCode)} Submission above the limit needs an active Cash Advance approval workflow.`,
          ),
        );
      }
      if (!request.overLimitAcknowledged) {
        throw new BadRequestException(body(CashAdvanceLimitErrorCodes.acknowledgementRequired, describeCashAdvanceLimitWarning(evaluation, baseCurrencyCode)));
      }
    }

    return {
      ...evaluation,
      evaluatedAt: new Date().toISOString(),
      overLimitSubmission: settings.overLimitSubmission,
      flagged: overLimit,
      acknowledgedByUserId: overLimit ? request.userId : null,
      currencyCode: request.currencyCode?.trim() || baseCurrencyCode,
      baseCurrencyCode,
      exchangeRate: new Prisma.Decimal(request.exchangeRate ?? 1).toString(),
      partyCode: party.partyCodeNo,
      partyName,
    };
  }

  /** Existing request policies, unchanged: they apply alongside the two limits. */
  private async assertRequestPolicy(
    tx: Prisma.TransactionClient,
    companyId: number,
    settings: CashAdvanceSettings,
    partyName: string,
    active: Awaited<ReturnType<CashAdvanceLimitService['resolve']>>['active'],
    amount: Prisma.Decimal.Value,
  ) {
    const now = new Date();
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(now);
    const open = active.filter((row) => row.cashAdvance.status === CashAdvanceStatus.POSTED && row.usage.gt(0));
    const overdue = open.some(({ cashAdvance }) =>
      cashAdvance.liquidationDueAt
        ? cashAdvance.liquidationDueAt < now
        : Boolean(cashAdvance.liquidationDueDate && cashAdvance.liquidationDueDate.toISOString().slice(0, 10) < today),
    );
    if ((settings.requestPolicy === 'BLOCK_ANY' && open.length) || (settings.requestPolicy === 'BLOCK_OVERDUE' && overdue)) {
      throw new BadRequestException(`${partyName} has an outstanding Cash Advance that blocks another request under the selected policy.`);
    }
    if (settings.requestPolicy === 'SPECIAL_APPROVAL' && active.length) {
      // The request must actually go through approval: the rule matching its amount needs approvers.
      const { path } = await resolveSubmissionApproval(tx, companyId, CashAdvanceModuleCode, amount);
      if (!path.length) throw new BadRequestException(`${partyName} needs an active Cash Advance approval rule for another request.`);
    }
  }
}
