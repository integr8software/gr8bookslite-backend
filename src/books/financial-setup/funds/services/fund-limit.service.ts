import { BadRequestException, Injectable } from '@nestjs/common';
import { FundLimitRequestStatus, FundStatus, Prisma } from '#gr8neo/prisma/books';
import { PermissionAction } from '../../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { writeModuleAuditEvent } from '../../../../common/utils/audit-trail.util';
import { parsePositiveBigIntId } from '../../../../common/utils/id.util';
import { roundMoney } from '../../../../common/utils/money.util';
import { getActiveCompanyId } from '../../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../../common/utils/module-permissions.util';
import { cleanOptional } from '../../../../common/utils/string-normalization.util';
import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { resolveSubmissionApproval } from '../../../system-administration/approval-management/utils/approval-rule-match.util';
import type { UpdateFundLimitStatusDto } from '../dto/funds.dto';
import { FundBalanceService } from './fund-balance.service';

const FundModuleCode = 'FUND';
const AuditConfig = { module: 'Funds', entityType: 'Fund' };
const formatMoney = (value: number) => value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type LimitFund = { id: bigint; companyId: number; fundCode: string; status: FundStatus; authorizedLimitAmount: Prisma.Decimal | null };

@Injectable()
export class FundLimitService {
  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly fundBalance: FundBalanceService,
  ) {}

  private get prisma() {
    return this.prismaProvider.persistence;
  }

  async request(tx: Prisma.TransactionClient, user: AuthUser, fund: LimitFund, value: number) {
    const amount = roundMoney(Number(value));
    if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException('Enter an Authorized Fund Amount greater than zero.');
    const current = fund.authorizedLimitAmount === null ? null : roundMoney(Number(fund.authorizedLimitAmount));
    if (current === amount) return null;
    if (fund.status === FundStatus.CLOSED) throw new BadRequestException(`Fund ${fund.fundCode} is closed: its Authorized Fund Amount cannot change.`);

    const pending = await tx.fundLimitRequest.findFirst({
      where: { fundId: fund.id, status: FundLimitRequestStatus.FOR_APPROVAL },
      select: { transactionNo: true, requestedAmount: true },
    });
    if (pending) {
      throw new BadRequestException(
        `Authorized Fund Amount ${formatMoney(Number(pending.requestedAmount))} (${pending.transactionNo}) is awaiting approval. Recall it before requesting another amount.`,
      );
    }
    await this.assertCoversCommittedCash(tx, fund, amount);

    const { path } = await resolveSubmissionApproval(tx, fund.companyId, FundModuleCode, amount);
    const isApprovedNow = path.length === 0 || path.some((approver) => approver.userId === user.id);
    const now = new Date();
    const transactionNo = `${fund.fundCode}-AFA${(await tx.fundLimitRequest.count({ where: { fundId: fund.id } })) + 1}`;
    const request = await tx.fundLimitRequest.create({
      data: {
        companyId: fund.companyId,
        fundId: fund.id,
        transactionNo,
        previousAmount: current === null ? null : new Prisma.Decimal(current),
        requestedAmount: new Prisma.Decimal(amount),
        status: isApprovedNow ? FundLimitRequestStatus.APPROVED : FundLimitRequestStatus.FOR_APPROVAL,
        submittedAt: now,
        submittedByUserId: user.id,
        ...(isApprovedNow ? { approvedAt: now, approvedByUserId: user.id } : {}),
        createdByUserId: user.id,
      },
    });
    const change = `${current === null ? 'none' : formatMoney(current)} -> ${formatMoney(amount)}`;
    if (isApprovedNow) {
      await tx.fund.update({ where: { id: fund.id }, data: { authorizedLimitAmount: new Prisma.Decimal(amount), updatedByUserId: user.id } });
      await this.audit(tx, user, fund, 'LIMIT_APPROVE', `Authorized Fund Amount set to ${formatMoney(amount)} (${transactionNo}).`, {
        authorizedLimitAmount: change,
        approval: path.length ? 'Approved by the requesting approver' : 'No approval rule applies',
      });
    } else {
      await this.audit(tx, user, fund, 'LIMIT_SUBMIT', `Submitted Authorized Fund Amount ${formatMoney(amount)} (${transactionNo}) for approval.`, {
        authorizedLimitAmount: change,
      });
    }
    return request;
  }

  async approve(tx: Prisma.TransactionClient, user: AuthUser, requestId: bigint) {
    const request = await tx.fundLimitRequest.findUniqueOrThrow({ where: { id: requestId } });
    if (request.status !== FundLimitRequestStatus.APPROVED) throw new BadRequestException(`Request ${request.transactionNo} is not approved.`);
    await this.fundBalance.lockFund(tx, request.fundId);
    const fund = await tx.fund.findUniqueOrThrow({
      where: { id: request.fundId },
      select: { id: true, companyId: true, fundCode: true, status: true, authorizedLimitAmount: true },
    });
    const amount = roundMoney(Number(request.requestedAmount));
    await this.assertCoversCommittedCash(tx, fund, amount);
    await tx.fund.update({ where: { id: fund.id }, data: { authorizedLimitAmount: request.requestedAmount, updatedByUserId: user.id } });
    const previous = fund.authorizedLimitAmount === null ? 'none' : formatMoney(Number(fund.authorizedLimitAmount));
    await this.audit(tx, user, fund, 'LIMIT_APPROVE', `Approved Authorized Fund Amount ${formatMoney(amount)} (${request.transactionNo}).`, {
      authorizedLimitAmount: `${previous} -> ${formatMoney(amount)}`,
    });
  }

  async updateStatus(user: AuthUser, id: string, dto: UpdateFundLimitStatusDto) {
    const companyId = getActiveCompanyId(user);
    ensureModuleAction(user, companyId, FundModuleCode, PermissionAction.UPDATE, 'You do not have permission to manage funds.');
    await this.core.assertCompanyAccess(user, companyId);
    const fundId = parsePositiveBigIntId(id, 'Fund ID');
    return this.prisma.$transaction(async (tx) => {
      const fund = await tx.fund.findFirst({ where: { id: fundId, companyId, deletedAt: null }, select: { id: true, fundCode: true } });
      if (!fund) throw new BadRequestException('Fund not found.');
      const pending = await tx.fundLimitRequest.findFirst({ where: { fundId, status: FundLimitRequestStatus.FOR_APPROVAL } });
      if (!pending) throw new BadRequestException(`Fund ${fund.fundCode} has no Authorized Fund Amount awaiting approval.`);
      const reason = cleanOptional(dto.reason) ?? null;
      await tx.fundLimitRequest.update({
        where: { id: pending.id },
        data: { status: FundLimitRequestStatus.CANCELLED, cancelledAt: new Date(), cancelledByUserId: user.id, cancelReason: reason, updatedByUserId: user.id },
      });
      await this.audit(tx, user, { ...fund, companyId }, 'LIMIT_CANCEL', `Recalled Authorized Fund Amount request ${pending.transactionNo}.`, { reason });
      return { message: 'Authorized Fund Amount request recalled successfully.' };
    });
  }

  private async assertCoversCommittedCash(tx: Prisma.TransactionClient, fund: LimitFund, amount: number) {
    const balance = await this.fundBalance.getBalance(fund.companyId, fund.id, { client: tx });
    const committed = roundMoney(balance.authorizedAmount + balance.pendingFundingAmount);
    if (amount < committed) {
      throw new BadRequestException(
        `The Authorized Fund Amount of fund ${fund.fundCode} cannot be below ${formatMoney(committed)}, the cash already given or being paid to it. Return cash first to lower it.`,
      );
    }
  }

  private audit(
    tx: Prisma.TransactionClient,
    user: AuthUser,
    fund: { id: bigint; companyId: number; fundCode: string },
    action: string,
    description: string,
    details: Record<string, unknown>,
  ) {
    return writeModuleAuditEvent(this.core, AuditConfig, {
      user,
      companyId: fund.companyId,
      recordId: fund.id,
      transNo: fund.fundCode,
      action,
      description,
      details: details as never,
      client: tx,
    });
  }
}
