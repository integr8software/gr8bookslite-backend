import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { PurchaseOrderService } from '../../purchasing/purchase-order/purchase-order.service';
import { randomUUID } from 'node:crypto';
import {
  AccountsPayableVoucherStatus,
  AcknowledgementReceiptStatus,
  AdvancesToSuppliers,
  BillingInvoiceStatus,
  BillingStatementStatus,
  BillingStatus,
  BankDepositStatus,
  CashAdvanceStatus,
  CashVoucherStatus,
  CollectionReceiptStatus,
  DisbursementVoucherStatus,
  JournalVoucherStatus,
  OfficialReceiptStatus,
  PcfRfCountSheetStatus,
  FundLimitRequestStatus,
  FundOpeningStatus,
  PettyCashReplenishmentStatus,
  PettyCashVoucherStatus,
  PostDatedCheckStatus,
  PurchaseRequestStatus,
  Prisma,
  ProvisionalReceiptStatus,
  RevolvingFundReplenishmentStatus,
  RequestForPaymentStatus,
  RevolvingFundStatus,
  ServiceInvoiceStatus,
} from '#gr8neo/prisma/books';
import { Prisma as CorePrisma } from '#gr8neo/prisma/core';
import { WorkspaceUserNotificationScope } from '../../../common/constants/user-notification.constants';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { hasReservedRoleAccess } from '../../../common/utils/module-access.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { RealtimeRooms } from '../../../core/realtime/realtime.constants';
import { RealtimeService } from '../../../core/realtime/realtime.service';
import { stringifyAuditMetadataValue } from '../../../common/utils/audit-metadata.util';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import {
  formatTransactionNumber,
  resolveTransactionNumberForCompanyBranch,
  resolveTransactionNumberSequenceForCompanyBranch,
  pickRequestedTransactionNumber,
} from '../transaction-number-sequences/transaction-number-sequence.helper';
import { ApprovalTransactionActionDto } from './dto/approval-transaction-action.dto';
import { CashAdvanceSettingsService } from '../../cash-disbursements/cash-advance/settings/cash-advance-settings.service';
import { UpsertApprovalWorkflowDto } from './dto/upsert-approval-workflow.dto';
import { ApprovalRuleInclude, ApprovalRulePayload, mapApprovalRulesToWorkflows } from './mappers/approval-workflow.mapper';
import {
  findMatchingApprovalRule,
  getRuleApprovalPath,
  isSequentialApprovalRule,
  resolveSubmissionApproval,
  type RuleApprovalPathEntry,
} from './utils/approval-rule-match.util';
import { CashAdvanceSettlementService } from '../../cash-disbursements/cash-advance/cash-advance-settlement.service';
import { assertReceiptReadyForPosting } from '../../inventory/delivery-receipt/delivery-receipt-sales-order-balance';
import { FundLifecycleSyncService } from '../../financial-setup/funds/services/fund-lifecycle-sync.service';
import { FundLimitService } from '../../financial-setup/funds/services/fund-limit.service';
import { FundOpeningService } from '../../financial-setup/funds/services/fund-opening.service';
import { assertSalesInvoiceReceiptBalance } from '../../sales/sales-invoice/sales-invoice-receipt-balance';
import { assertSalesInvoiceEntriesBalanced, setSalesInvoiceJournalStatus } from '../../sales/sales-invoice/sales-invoice-journal';
import { assertCollectionReceiptInvoiceBalance } from '../../cash-receipts/collection-receipt/utils/collection-receipt-invoice-balance';
import {
  assertFirstQuotationForOrder,
  assertFirstOrderForReceipt,
  assertFirstReceiptForInvoice,
  assertFirstInvoiceForCollection,
} from '../../sales/sales-flow-fifo';
import { assertNotBackdated, isOfficialNumber } from '../../sales/sales-document-number-order';
import { BankDepositService } from '../../cash-receipts/bank-deposit/bank-deposit.service';
import { assertPostDatedCheckBranchAccess, getPostDatedCheckBranchIds } from '../../cash-receipts/post-dated-check/utils/post-dated-check-access';
import {
  assertPostDatedCheckReady,
  endReleasedCheckCustody,
  freePostDatedCheckReservations,
} from '../../cash-receipts/post-dated-check/utils/post-dated-check-custody';
import { issuePostDatedCheckNumber } from '../../cash-receipts/post-dated-check/utils/post-dated-check-number';

@Injectable()
export class ApprovalManagementService {
  private get prisma() {
    return this.prismaProvider?.persistence ?? (this.prismaProvider as unknown as BooksPrismaService['persistence']);
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly moduleSettings: CashAdvanceSettingsService,
    private readonly cashAdvanceSettlement: CashAdvanceSettlementService,
    private readonly realtime: RealtimeService,
    @Optional() private readonly purchaseOrders?: PurchaseOrderService,
    @Optional() private readonly fundLifecycle?: FundLifecycleSyncService,
    @Optional() private readonly fundOpening?: FundOpeningService,
    @Optional() private readonly bankDeposits?: BankDepositService,
    @Optional() private readonly fundLimit?: FundLimitService,
  ) {}

  async findTransactionModules() {
    const modules = await this.core.findManyModules({
      where: {
        OR: TransactionModuleTypeWhere,
        isActive: true,
      },
      select: {
        code: true,
        id: true,
        name: true,
      },
      orderBy: {
        name: 'asc',
      },
    });

    return { modules };
  }

  async findWorkflows(user: AuthUser) {
    const companyId = this.getCompanyContext(user);
    const db = this.approvalDb(this.prisma);
    const rules = await db.approvalRule.findMany({
      where: {
        companyId,
      },
      include: ApprovalRuleInclude,
      orderBy: [
        {
          moduleScope: 'asc',
        },
        {
          routeName: 'asc',
        },
      ],
    });

    return {
      workflows: mapApprovalRulesToWorkflows(rules as ApprovalRulePayload[]),
    };
  }

  async upsertWorkflow(user: AuthUser, moduleCodeParam: string, dto: UpsertApprovalWorkflowDto) {
    const companyId = this.getCompanyContext(user);
    const moduleCode = dto.moduleCode.trim();

    if (!moduleCode || moduleCode !== moduleCodeParam.trim()) {
      throw new BadRequestException('Module code does not match the requested workflow.');
    }

    await this.assertTransactionModuleExists(moduleCode);
    await this.assertApproversBelongToCompany(companyId, dto);

    const rules = await this.prisma.$transaction(async (tx) => {
      const approvalTx = this.approvalDb(tx);

      await approvalTx.approvalRule.deleteMany({
        where: {
          companyId,
          moduleScope: moduleCode,
        },
      });

      const stageBySequence = new Map(dto.stages.map((stage) => [stage.sequence, stage]));
      const selectedApproverIds = [...new Set(dto.stages.flatMap((stage) => stage.approverIds))];
      const sourceApproverSetupIds = [
        ...new Set(dto.stages.map((stage) => stage.sourceApproverSetupId?.trim()).filter((setupId): setupId is string => Boolean(setupId))),
      ];
      const sourceApproverSetups = (await approvalTx.approverSetup.findMany({
        where: {
          companyId,
          moduleScope: moduleCode,
          OR: [
            ...(sourceApproverSetupIds.length
              ? [
                  {
                    id: {
                      in: sourceApproverSetupIds,
                    },
                  },
                ]
              : []),
            {
              approvers: {
                some: {
                  userId: {
                    in: selectedApproverIds,
                  },
                },
              },
            },
          ],
        },
        include: {
          approvers: true,
        },
      })) as ApproverSetupWithUsers[];

      const foundSourceApproverSetupIds = new Set(sourceApproverSetups.map((setup) => setup.id));

      if (sourceApproverSetupIds.some((setupId) => !foundSourceApproverSetupIds.has(setupId))) {
        throw new BadRequestException('Choose approver setup records that still exist for this module.');
      }

      const sourceApproverSetupById = new Map(sourceApproverSetups.map((setup) => [setup.id, setup]));

      const routingRules = dto.routingRules.length
        ? dto.routingRules
        : [
            {
              amountOperator: 'greaterThan',
              amountValue: '',
              basis: 'default' as const,
              name: 'Otherwise',
              sequence: 1,
              stageSequences: [...stageBySequence.keys()].sort((first, second) => first - second),
            },
          ];

      for (const rule of routingRules.sort((first, second) => first.sequence - second.sequence)) {
        const selectedStages = rule.stageSequences.map((sequence) => stageBySequence.get(sequence));

        if (selectedStages.some((stage) => !stage)) {
          throw new BadRequestException('Choose approval stages that still exist in this workflow.');
        }

        const approvalPath = selectedStages.map((stage, index) => {
          const selectedStage = stage as (typeof dto.stages)[number];
          const userId = selectedStage.approverIds[0];
          const sourceSetupId = selectedStage.sourceApproverSetupId?.trim();
          const sourceSetup = sourceSetupId
            ? sourceApproverSetupById.get(sourceSetupId)
            : sourceApproverSetups.find((setup) => setup.approvers.some((approver) => approver.userId === userId));

          if (!sourceSetup?.approvers.some((approver) => approver.userId === userId)) {
            throw new BadRequestException('Choose approvers that still belong to the selected approver setup.');
          }

          return {
            approverSetupId: sourceSetup.id,
            sequence: index + 1,
            userId,
          };
        });
        const primaryApproverSetupId = approvalPath[0]?.approverSetupId;

        if (!primaryApproverSetupId) {
          throw new BadRequestException('Choose at least one approval path for every rule.');
        }

        if (new Set(approvalPath.map((entry) => entry.approverSetupId)).size > 1) {
          throw new BadRequestException('Each approval rule must use approvers from one approver setup.');
        }

        await Promise.all(
          approvalPath.map((entry) =>
            approvalTx.approverSetupUser.updateMany({
              where: {
                approverSetupId: entry.approverSetupId,
                userId: entry.userId,
              },
              data: {
                sequence: entry.sequence,
              },
            }),
          ),
        );

        await approvalTx.approvalRule.create({
          data: {
            amount: rule.amountValue?.trim() ?? '',
            amountRule: rule.amountOperator,
            approverSetupId: primaryApproverSetupId,
            companyId,
            description: dto.description?.trim() ?? '',
            moduleName: dto.moduleName.trim(),
            moduleScope: moduleCode,
            routeName: rule.name.trim(),
            ruleType: rule.basis,
            status: dto.status.trim(),
          },
        });
      }

      return approvalTx.approvalRule.findMany({
        where: {
          companyId,
          moduleScope: moduleCode,
        },
        include: ApprovalRuleInclude,
        orderBy: {
          routeName: 'asc',
        },
      });
    });

    const [workflow] = mapApprovalRulesToWorkflows(rules as ApprovalRulePayload[]);

    return {
      message: 'Approval workflow saved.',
      workflow,
    };
  }

  async inactivateWorkflow(user: AuthUser, workflowId: string) {
    const companyId = this.getCompanyContext(user);
    const moduleScope = workflowId.trim();
    const db = this.approvalDb(this.prisma);
    const existingRule = await db.approvalRule.findFirst({
      where: {
        companyId,
        moduleScope,
      },
      select: {
        id: true,
      },
    });

    if (!existingRule) {
      throw new NotFoundException('Approval workflow not found.');
    }

    await db.approvalRule.updateMany({
      where: {
        companyId,
        moduleScope,
      },
      data: {
        status: 'Inactive',
      },
    });

    const rules = await db.approvalRule.findMany({
      where: {
        companyId,
        moduleScope,
      },
      include: ApprovalRuleInclude,
      orderBy: {
        routeName: 'asc',
      },
    });
    const [workflow] = mapApprovalRulesToWorkflows(rules as ApprovalRulePayload[]);

    return workflow;
  }

  async findTransactions(user: AuthUser, includeHistory = false) {
    const companyId = this.getCompanyContext(user);
    const canMonitorAll = includeHistory && hasReservedRoleAccess(user, companyId);
    const headers = [
      ...(await this.findPendingJournalHeaders(companyId)),
      ...(await this.findPendingPettyCashVouchers(companyId)),
      ...(await this.findPendingPettyCashReplenishments(companyId)),
      ...(await this.findPendingRevolvingFunds(companyId)),
      ...(await this.findPendingRevolvingFundReplenishments(companyId)),
      ...(await this.findPendingRequestForPayments(companyId)),
      ...(await this.findPendingPcfRfCountSheets(companyId)),
      ...(this.prisma.fundOpening ? await this.findPendingFundOpenings(companyId) : []),
      ...(this.prisma.fundLimitRequest ? await this.findPendingFundLimitRequests(companyId) : []),
      ...(this.prisma.postDatedCheckRegistry ? await this.findPendingPostDatedChecks(user, companyId) : []),
      ...(await this.findPendingAdvancesToSuppliers(companyId)),
      ...(await this.findPendingCashAdvances(companyId)),
      ...(this.prisma.purchaseRequest ? await this.findPendingPurchaseRequests(companyId) : []),
      ...(this.prisma.purchaseOrder ? await this.findPendingPurchaseOrders(companyId) : []),
      ...(this.prisma.salesQuotation ? await this.findPendingSalesQuotations(companyId) : []),
      ...(this.prisma.serviceQuotation ? await this.findPendingServiceQuotations(companyId) : []),
      ...(this.prisma.serviceInvoice ? await this.findPendingServiceInvoices(companyId) : []),
      ...(this.prisma.salesOrder ? await this.findPendingSalesOrders(companyId) : []),
      ...(this.prisma.salesInvoice ? await this.findPendingSalesInvoices(companyId) : []),
      ...(this.prisma.deliveryReceipt ? await this.findPendingDeliveryReceipts(companyId) : []),
      ...(this.prisma.disbursementVoucher ? await this.findPendingDisbursementVouchers(companyId) : []),
    ];
    const rulesByScope = await this.findActiveRulesByScope(companyId, [...new Set(headers.map((header) => getApprovalModuleScope(header.referenceType)))]);
    const apvAmounts = await this.findAccountsPayableVoucherAmounts(companyId, headers);
    const sourceReferenceNos = await this.findSourceTransactionReferenceNos(companyId, headers);
    const transactions: Array<ReturnType<typeof mapApprovalContext>> = [];
    const contexts: ApprovalContext[] = [];

    for (const header of headers) {
      const context = await this.buildApprovalContext(this.prisma, companyId, header, rulesByScope, apvAmounts, sourceReferenceNos);

      if (context && context.progress.status !== ApprovalStatusDraft) {
        contexts.push(context);
      }
    }

    const missingUserIds = [...new Set(contexts.flatMap((c) => c.progress.approvers.filter((a) => !a.user?.name).map((a) => a.userId)))];
    const userMap = missingUserIds.length > 0 && this.core ? await this.core.auditUserNames(missingUserIds) : new Map<number, string>();

    for (const context of contexts) {
      transactions.push(mapApprovalContext(context, user.id, userMap));
    }

    const visibleTransactions = canMonitorAll ? transactions : transactions.filter((transaction) => transaction.canUpdateStatus);
    return includeHistory
      ? {
          canMonitorAll,
          historyTransactions: await this.findCompletedTransactions(user, companyId, canMonitorAll ? undefined : user.id),
          transactions: visibleTransactions,
        }
      : { transactions: visibleTransactions };
  }

  private async findCompletedTransactions(user: AuthUser, companyId: number, actorUserId?: number) {
    const db = this.approvalDb(this.prisma);
    const found = (await db.approvalTransaction.findMany({
      where: {
        companyId,
        ...(actorUserId === undefined
          ? {}
          : {
              approvers: {
                some: { userId: actorUserId, status: { in: [ApprovalStatusApproved, ApprovalStatusDisapproved, ApprovalStatusReturnedForRevision] } },
              },
            }),
        OR: [{ status: { in: [ApprovalStatusApproved, ApprovalStatusDisapproved] } }, { approvers: { some: { status: ApprovalStatusReturnedForRevision } } }],
      },
      include: ApprovalTransactionInclude,
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
    })) as ApprovalTransactionPayload[];
    const completed = await this.excludeInaccessiblePostDatedChecks(user, companyId, found);
    if (!completed.length) return [];

    const missingUserIds = [
      ...new Set(completed.flatMap((transaction) => transaction.approvers.filter((approver) => !approver.user?.name).map((approver) => approver.userId))),
    ];
    const userMap = missingUserIds.length > 0 && this.core ? await this.core.auditUserNames(missingUserIds) : new Map<number, string>();
    const displayReferenceNos = await this.findHistoricalDisplayReferenceNos(companyId, completed);

    return completed.map((transaction) => mapHistoricalApprovalTransaction(transaction, userMap, displayReferenceNos));
  }

  private async excludeInaccessiblePostDatedChecks(user: AuthUser, companyId: number, transactions: ApprovalTransactionPayload[]) {
    const registryIdOf = (transaction: ApprovalTransactionPayload) => {
      const reference = parseApprovalStateReferenceNo(transaction.referenceNo);
      return reference?.referenceType === PostDatedCheckReferenceType ? reference.referenceId : null;
    };
    const registryIds = transactions.map(registryIdOf).filter((id): id is bigint => id !== null);
    if (!registryIds.length) return transactions;
    const branchIds = getPostDatedCheckBranchIds(user, companyId);
    if (!branchIds) return transactions;

    const accessible = (await this.approvalDb(this.prisma).postDatedCheckRegistry.findMany({
      where: { companyId, id: { in: registryIds }, branchUnitId: { in: branchIds } },
      select: { id: true },
    })) as Array<{ id: bigint }>;
    const accessibleIds = new Set(accessible.map((registry) => registry.id));
    return transactions.filter((transaction) => {
      const registryId = registryIdOf(transaction);
      return registryId === null || accessibleIds.has(registryId);
    });
  }

  private async findHistoricalDisplayReferenceNos(companyId: number, transactions: ApprovalTransactionPayload[]) {
    const references = transactions
      .map((transaction) => parseApprovalStateReferenceNo(transaction.referenceNo))
      .filter((reference): reference is { referenceId: bigint; referenceType: string } => Boolean(reference));
    const referenceNos = new Map<string, string>();
    const idsByType = new Map<string, bigint[]>();

    for (const reference of references) {
      idsByType.set(reference.referenceType, [...(idsByType.get(reference.referenceType) ?? []), reference.referenceId]);
    }

    const purchaseRequestIds = idsByType.get(PurchaseRequestReferenceType) ?? [];
    if (purchaseRequestIds.length && this.prisma.purchaseRequest) {
      const requests = (await this.approvalDb(this.prisma).purchaseRequest.findMany({
        where: { companyId, id: { in: purchaseRequestIds }, deletedAt: null },
        select: { id: true, transNo: true },
      })) as Array<{ id: bigint; transNo: string }>;
      for (const request of requests) referenceNos.set(getSourceReferenceKey(PurchaseRequestReferenceType, request.id), request.transNo);
    }

    const purchaseOrderIds = idsByType.get(PurchaseOrderReferenceType) ?? [];
    if (purchaseOrderIds.length && this.prisma.purchaseOrder) {
      const orders = (await this.approvalDb(this.prisma).purchaseOrder.findMany({
        where: { companyId, id: { in: purchaseOrderIds }, deletedAt: null },
        select: { id: true, transNo: true },
      })) as Array<{ id: bigint; transNo: string }>;
      for (const order of orders) referenceNos.set(getSourceReferenceKey(PurchaseOrderReferenceType, order.id), order.transNo);
    }

    const db = this.approvalDb(this.prisma);
    const directTransactionSources = [
      { referenceType: SalesQuotationReferenceType, source: db.salesQuotation },
      { referenceType: ServiceQuotationReferenceType, source: db.serviceQuotation },
      { referenceType: ServiceInvoiceReferenceType, source: db.serviceInvoice },
      { referenceType: SalesOrderReferenceType, source: db.salesOrder },
      { referenceType: 'SALE', source: db.salesInvoice },
      { referenceType: 'DR', source: db.deliveryReceipt },
    ] as const;
    for (const { referenceType, source } of directTransactionSources) {
      const referenceIds = idsByType.get(referenceType) ?? [];
      if (!referenceIds.length) continue;

      const records = (await source.findMany({
        where: { companyId, id: { in: referenceIds }, deletedAt: null },
        select: { id: true, transactionNo: true },
      })) as Array<{ id: bigint; transactionNo: string }>;
      for (const record of records) referenceNos.set(getSourceReferenceKey(referenceType, record.id), record.transactionNo);
    }

    const postDatedCheckIds = idsByType.get(PostDatedCheckReferenceType) ?? [];
    if (postDatedCheckIds.length) {
      const registries = (await db.postDatedCheckRegistry.findMany({
        where: { companyId, id: { in: postDatedCheckIds } },
        select: { id: true, registryNo: true },
      })) as Array<{ id: bigint; registryNo: string }>;
      for (const registry of registries) referenceNos.set(getSourceReferenceKey(PostDatedCheckReferenceType, registry.id), registry.registryNo);
    }

    const journalReferenceTypes = references
      .map(({ referenceType }) => referenceType)
      .filter((referenceType) => JournalBackedApprovalSourceScopes.includes(referenceType as (typeof JournalBackedApprovalSourceScopes)[number]));
    const journalReferenceIds = references.filter(({ referenceType }) => journalReferenceTypes.includes(referenceType)).map(({ referenceId }) => referenceId);
    if (journalReferenceTypes.length && journalReferenceIds.length) {
      const headers = (await this.approvalDb(this.prisma).journalEntryHeader.findMany({
        where: { companyId, referenceType: { in: [...new Set(journalReferenceTypes)] }, referenceId: { in: journalReferenceIds } },
        select: JournalEntryHeaderSelect,
      })) as JournalEntryHeaderPayload[];
      const sourceReferenceNos = await this.findSourceTransactionReferenceNos(companyId, headers);
      for (const header of headers) {
        const key = getSourceReferenceKey(header.referenceType, header.referenceId);
        const displayReferenceNo = getJournalEntryDisplayReferenceNo(header, sourceReferenceNos);
        if (displayReferenceNo) referenceNos.set(key, displayReferenceNo);
      }
    }

    return referenceNos;
  }

  async findTransactionHistory(user: AuthUser, moduleId: string, referenceId: string) {
    const companyId = this.getCompanyContext(user);
    const moduleScope = moduleId.trim().toUpperCase();
    const normalizedReferenceId = referenceId.trim();
    if (!moduleScope || !normalizedReferenceId) {
      throw new BadRequestException('Module ID and reference ID are required.');
    }
    if (moduleScope === PostDatedCheckReferenceType) await this.assertPostDatedCheckAccess(user, companyId, normalizedReferenceId);

    const logs = await this.core.findManyAuditLogs({
      where: { companyId, entityType: `Transaction:${moduleScope}`, entityId: normalizedReferenceId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const actorUserIds = logs.map((log) => log.actorUserId).filter((uid): uid is number => typeof uid === 'number');
    const userMap = await this.core.auditUserNames(actorUserIds);

    return logs.map((log) => ({
      action: log.action,
      label:
        typeof log.metadata === 'object' && log.metadata !== null && 'label' in log.metadata ? stringifyAuditMetadataValue(log.metadata.label) : log.action,
      actor: (log.actorUserId ? userMap.get(log.actorUserId) : null) ?? 'System',
      createdAt: log.createdAt,
      remarks: typeof log.metadata === 'object' && log.metadata !== null && 'remarks' in log.metadata ? stringifyAuditMetadataValue(log.metadata.remarks) : '',
    }));
  }

  async findTransactionAuditTrail(user: AuthUser, moduleId: string, referenceId: string) {
    const companyId = this.getCompanyContext(user);
    const moduleScope = moduleId.trim().toUpperCase();
    const normalizedReferenceId = referenceId.trim();
    const referenceType = getApprovalAuditReferenceType(moduleScope);
    if (!moduleScope || !normalizedReferenceId || !referenceType) {
      throw new BadRequestException('Module ID and reference ID are required for the audit trail.');
    }
    if (referenceType === PostDatedCheckReferenceType) await this.assertPostDatedCheckAccess(user, companyId, normalizedReferenceId);

    const auditTarget = getApprovalAuditTarget(referenceType);
    const entityType = auditTarget?.entityType ?? `Transaction:${referenceType}`;
    const where = { companyId, entityType, entityId: normalizedReferenceId };
    const [logs, total] = await Promise.all([
      this.core.findManyAuditLogs({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 100,
      }),
      this.core.countAuditLog({ where }),
    ]);
    const actorUserIds = [...new Set(logs.map((log) => log.actorUserId).filter((actorId): actorId is number => typeof actorId === 'number'))];
    const userMap = actorUserIds.length ? await this.core.auditUserNames(actorUserIds) : new Map<number, string>();

    return {
      events: logs.map((log) => {
        const metadata =
          typeof log.metadata === 'object' && log.metadata !== null && !Array.isArray(log.metadata) ? (log.metadata as Record<string, unknown>) : {};
        const action = log.action || 'Activity';
        const label = typeof metadata.label === 'string' ? metadata.label : formatAuditActionLabel(action);
        const description = typeof metadata.description === 'string' ? metadata.description : action;

        return {
          id: log.id.toString(),
          action,
          label,
          actorName: (typeof log.actorUserId === 'number' ? userMap.get(log.actorUserId) : null) ?? 'Unknown user',
          description,
          createdAt: log.createdAt.toISOString(),
        };
      }),
      total,
    };
  }

  async findUserNotifications(user: AuthUser) {
    const companyId = this.getCompanyContext(user);
    const notifications = await this.prisma.$queryRaw<
      Array<{
        id: string;
        title: string;
        body: string;
        moduleScope: string;
        referenceId: string;
        isRead: boolean;
        createdAt: Date;
      }>
    >(Prisma.sql`
      SELECT id::text AS id, title, body, module_scope AS "moduleScope",
        reference_id AS "referenceId", is_read AS "isRead", created_at AS "createdAt"
      FROM user_notifications
      WHERE (company_id = ${companyId} OR module_scope = ${WorkspaceUserNotificationScope}) AND user_id = ${user.id}
      ORDER BY created_at DESC
      LIMIT 100
    `);

    return { notifications };
  }

  async markUserNotificationRead(user: AuthUser, notificationId: string) {
    const companyId = this.getCompanyContext(user);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(notificationId)) {
      throw new BadRequestException('Notification ID is invalid.');
    }

    const updated = await this.prisma.$executeRaw(Prisma.sql`
      UPDATE user_notifications SET is_read = TRUE, read_at = CURRENT_TIMESTAMP
      WHERE id = ${notificationId}::uuid AND (company_id = ${companyId} OR module_scope = ${WorkspaceUserNotificationScope}) AND user_id = ${user.id}
    `);
    if (updated !== 1) throw new NotFoundException('Notification not found.');
    return { message: 'Notification marked as read.' };
  }

  async markAllUserNotificationsRead(user: AuthUser) {
    const companyId = this.getCompanyContext(user);
    const updated = await this.prisma.$executeRaw(Prisma.sql`
      UPDATE user_notifications SET is_read = TRUE, read_at = CURRENT_TIMESTAMP
      WHERE (company_id = ${companyId} OR module_scope = ${WorkspaceUserNotificationScope}) AND user_id = ${user.id} AND is_read = FALSE
    `);
    return { updatedCount: updated };
  }

  async resolveSalesQuotationSubmissionStatus(
    client: Prisma.TransactionClient,
    quotation: {
      companyId: number;
      grossAmount: Prisma.Decimal;
    },
  ) {
    const rulesByScope = await this.findActiveRulesByScope(quotation.companyId, [SalesQuotationReferenceType], client);
    const rule = findMatchingApprovalRule(rulesByScope.get(SalesQuotationReferenceType) ?? [], new Prisma.Decimal(quotation.grossAmount));
    const approvalPath = rule ? getRuleApprovalPath(rule) : [];

    return rule && approvalPath.length ? 'FOR_APPROVAL' : 'DRAFT';
  }

  async resolveServiceQuotationSubmissionStatus(client: Prisma.TransactionClient, quotation: { companyId: number; grossAmount: Prisma.Decimal }) {
    const rulesByScope = await this.findActiveRulesByScope(quotation.companyId, [ServiceQuotationReferenceType], client);
    const rule = findMatchingApprovalRule(rulesByScope.get(ServiceQuotationReferenceType) ?? [], new Prisma.Decimal(quotation.grossAmount));
    const approvalPath = rule ? getRuleApprovalPath(rule) : [];
    return rule && approvalPath.length ? 'FOR_APPROVAL' : 'DRAFT';
  }

  /** FOR_APPROVAL when an active SVI approval rule with approvers matches the invoice amount; otherwise DRAFT. */
  async resolveServiceInvoiceSubmissionStatus(client: Prisma.TransactionClient, invoice: { companyId: number; grossAmount: Prisma.Decimal }) {
    const rulesByScope = await this.findActiveRulesByScope(invoice.companyId, [ServiceInvoiceReferenceType], client);
    const rule = findMatchingApprovalRule(rulesByScope.get(ServiceInvoiceReferenceType) ?? [], new Prisma.Decimal(invoice.grossAmount));
    const approvalPath = rule ? getRuleApprovalPath(rule) : [];
    return rule && approvalPath.length ? ServiceInvoiceStatus.FOR_APPROVAL : ServiceInvoiceStatus.DRAFT;
  }

  async resolveSalesOrderSubmissionStatus(
    client: Prisma.TransactionClient,
    order: {
      companyId: number;
      grossAmount: Prisma.Decimal;
    },
  ) {
    const rulesByScope = await this.findActiveRulesByScope(order.companyId, [SalesOrderReferenceType], client);
    const rule = findMatchingApprovalRule(rulesByScope.get(SalesOrderReferenceType) ?? [], new Prisma.Decimal(order.grossAmount));
    const approvalPath = rule ? getRuleApprovalPath(rule) : [];

    return rule && approvalPath.length ? 'FOR_APPROVAL' : 'DRAFT';
  }

  async resolveDeliveryReceiptSubmissionStatus(
    client: Prisma.TransactionClient,
    receipt: {
      companyId: number;
      grossAmount: Prisma.Decimal;
    },
  ) {
    const rulesByScope = await this.findActiveRulesByScope(receipt.companyId, ['DR'], client);
    const rule = findMatchingApprovalRule(rulesByScope.get('DR') ?? [], new Prisma.Decimal(receipt.grossAmount));
    const approvalPath = rule ? getRuleApprovalPath(rule) : [];

    return rule && approvalPath.length ? 'For Approval' : 'Draft';
  }

  /**
   * What saving a document of this amount will do: no approval, or the approver path with the next and
   * final approver. When the saving user is the current approver, the client records that approval right
   * after saving (canSelfApprove), which completes the document when no other approver remains.
   */
  async getSubmissionPreview(user: AuthUser, moduleCode: string, amount: string, branchUnitId?: number) {
    const companyId = this.getCompanyContext(user);
    const { path, isSequential } = await resolveSubmissionApproval(this.prisma, companyId, getApprovalModuleScope(moduleCode), amount);
    const names = path.length ? await this.core.auditUserNames(path.map((entry) => entry.userId)) : new Map<number, string>();
    const approvers = path.map((entry) => ({ userId: entry.userId, sequence: entry.sequence, name: names.get(entry.userId) ?? `User ${entry.userId}` }));
    const userStep = approvers.find((approver) => approver.userId === user.id);
    // Sequential paths wait for the first approver; parallel paths let any listed approver act.
    const userIsNextApprover = Boolean(userStep && (!isSequential || approvers[0].userId === user.id));
    // Approval of the Cash Advance amount needs the approver to enter Approved Amounts in Approval Management.
    const amountEntryRequired =
      moduleCode === CashAdvanceReferenceType && (await this.moduleSettings.getCashAdvanceSettings(companyId, branchUnitId)).approvalAmountEnabled;
    const canSelfApprove = userIsNextApprover && !amountEntryRequired;
    const remaining = canSelfApprove ? approvers.filter((approver) => approver.userId !== user.id) : approvers;
    return {
      requiresApproval: approvers.length > 0,
      isSequential,
      approvers,
      nextApprover: remaining[0] ?? null,
      finalApprover: approvers.at(-1) ?? null,
      userIsApprover: Boolean(userStep),
      userIsNextApprover,
      userIsFinalApprover: approvers.at(-1)?.userId === user.id,
      canSelfApprove,
      completesOnSave: approvers.length > 0 && canSelfApprove && remaining.length === 0,
      amountEntryRequired,
    };
  }

  async approveTransaction(user: AuthUser, transactionId: string, dto: ApprovalTransactionActionDto = {}) {
    const companyId = this.getCompanyContext(user);
    const context = await this.getApprovalContextForAction(user, companyId, transactionId);
    const remarks = normalizeApprovalActionRemarks(dto.remarks);
    const approvers = [...context.progress.approvers].sort((first, second) => first.sequence - second.sequence);
    const currentApprover = approvers.find((approver) => approver.status !== ApprovalStatusApproved);
    const selectedApprover = approvers.find((approver) => approver.userId === user.id);
    const isSequential = isSequentialApprovalRule(context.rule);

    this.assertUserCanAct({
      action: 'approve',
      currentApprover,
      isSequential,
      selectedApprover,
    });
    await this.assertApproverStillHasAccess(user, companyId, context.header.referenceType);

    const now = new Date();
    let willComplete = approvers.every((approver) => approver.userId === user.id || approver.status === ApprovalStatusApproved);
    const isCashAdvance = context.header.referenceType === CashAdvanceReferenceType;
    if (dto.approvedAmount !== undefined) {
      throw new BadRequestException('Enter an Approved Amount for each Cash Advance employee row.');
    }
    if (dto.cashAdvanceRows !== undefined && !isCashAdvance) {
      throw new BadRequestException('Employee Approved Amounts apply only to Cash Advances.');
    }
    let approvedAmount: Prisma.Decimal | null = null;
    let amountAudit: Record<string, unknown> = {};

    const requesterUserId = await this.prisma.$transaction(async (tx) => {
      const approvalTx = this.approvalDb(tx);
      if (context.header.referenceType === PostDatedCheckReferenceType) {
        const lockedApprovers = await this.lockPostDatedCheckDecision(tx, context, user.id, 'approve');
        willComplete = lockedApprovers.every((approver) => approver.userId === user.id || approver.status === ApprovalStatusApproved);
      }

      if (isCashAdvance) {
        const source = await tx.cashAdvance.findFirst({
          where: { id: context.header.referenceId, companyId, deletedAt: null },
          select: { branchUnitId: true, limitEvaluation: true },
        });
        // A request submitted above a limit (allow-with-warning policy) needs the approver's explicit acknowledgement.
        const limitException = readFlaggedLimitException(source?.limitEvaluation);
        if (limitException && !dto.limitExceptionAcknowledged) {
          throw new BadRequestException('This Cash Advance exceeds a Cash Advance limit. Review and acknowledge the limit exception before approving.');
        }
        const settings = await this.moduleSettings.getCashAdvanceSettings(companyId, source?.branchUnitId);
        if (settings.approvalAmountEnabled && !dto.cashAdvanceRows?.length) {
          throw new BadRequestException('Enter an Approved Amount for every Cash Advance employee row.');
        }
        if (!settings.approvalAmountEnabled && dto.cashAdvanceRows !== undefined) {
          throw new BadRequestException('Approval of Amount is disabled in Cash Advance Module Settings. Refresh the Cash Advance.');
        }
        // One Advance Recipient per Cash Advance: the approved-amount row is the Cash Advance itself.
        const details = await tx.cashAdvance.findMany({
          where: { id: context.header.referenceId, companyId, deletedAt: null },
          select: { id: true, amount: true, partyNameSnapshot: true },
        });
        const requestedTotal = details.reduce((sum, detail) => sum.plus(detail.amount), new Prisma.Decimal(0));
        if (!requestedTotal.eq(context.amount))
          throw new BadRequestException('Cash Advance entries do not match the requested amount. Return the request for correction.');
        const submitted = settings.approvalAmountEnabled
          ? dto.cashAdvanceRows!
          : details.map((detail) => ({ detailId: detail.id.toString(), approvedAmount: detail.amount.toFixed(2) }));
        const amounts = new Map(submitted.map((row) => [row.detailId, row.approvedAmount]));
        if (submitted.length !== details.length || amounts.size !== details.length || details.some((detail) => !amounts.has(detail.id.toString()))) {
          throw new BadRequestException('Enter an Approved Amount for every employee row exactly once. Refresh the Cash Advance and try again.');
        }
        const allocations = details.map((detail) => {
          const value = amounts.get(detail.id.toString())!;
          if (!/^\d{1,16}(\.\d{1,2})?$/.test(value)) {
            throw new BadRequestException(`Enter a valid Approved Amount for ${detail.partyNameSnapshot}.`);
          }
          const amount = new Prisma.Decimal(value);
          if (amount.lt(0) || amount.gt(detail.amount)) {
            throw new BadRequestException(`Approved Amount for ${detail.partyNameSnapshot} must be between zero and the Requested Amount.`);
          }
          return amount;
        });
        approvedAmount = allocations.reduce((sum, amount) => sum.plus(amount), new Prisma.Decimal(0));
        if (!approvedAmount.gt(0))
          throw new BadRequestException('Total Approved Amount must be greater than zero. Disapprove the request if no amount is authorized.');
        amountAudit = {
          ...(limitException ? { limitException: { ...limitException, acknowledgedByUserId: user.id } } : {}),
          requestedAmount: context.amount.toFixed(2),
          approvedAmount: approvedAmount.toFixed(2),
          cashAdvanceRows: details.map((detail, index) => ({
            detailId: detail.id.toString(),
            partyName: detail.partyNameSnapshot,
            requestedAmount: detail.amount.toFixed(2),
            approvedAmount: allocations[index].toFixed(2),
          })),
        };
        const decision = await approvalTx.approvalTransactionApprover.updateMany({
          where: { transactionId: context.progress.id, userId: user.id, status: ApprovalStatusPending },
          data: { approvedAt: now, remarks, status: ApprovalStatusApproved },
        });
        if (decision.count !== 1) throw new BadRequestException('Your approval has already been recorded. Refresh the Cash Advance.');
        // Claim the pending request before changing approval state. This also
        // prevents a stale final approval from changing an authorized amount.
        const updated = await tx.cashAdvance.updateMany({
          where: { id: context.header.referenceId, companyId, deletedAt: null, status: CashAdvanceStatus.FOR_APPROVAL, amount: context.amount },
          data: { approvedAmount },
        });
        if (updated.count !== 1) throw new BadRequestException('Cash Advance changed. Refresh the request before approving.');
      }

      if (!isCashAdvance)
        await approvalTx.approvalTransactionApprover.update({
          where: {
            transactionId_userId: {
              transactionId: context.progress.id,
              userId: user.id,
            },
          },
          data: {
            approvedAt: now,
            remarks,
            status: ApprovalStatusApproved,
          },
        });

      await approvalTx.approvalTransaction.update({
        where: {
          id: context.progress.id,
        },
        data: {
          status: willComplete ? ApprovalStatusApproved : ApprovalStatusForApproval,
        },
      });

      if (willComplete) {
        if (context.header.referenceType === 'BD') {
          if (!this.bankDeposits) throw new BadRequestException('Bank Deposit approval is unavailable.');
          await this.bankDeposits.assertReadyForApproval(tx, companyId, context.header.referenceId);
        }
        if (context.header.referenceType === PostDatedCheckReferenceType)
          await assertPostDatedCheckReady(tx, companyId, context.header.referenceId, PostDatedCheckStatus.FOR_APPROVAL);
        const invoiceNumberBefore =
          context.header.referenceType === 'SALE'
            ? (await tx.salesInvoice.findFirst({ where: { companyId, id: context.header.referenceId }, select: { transactionNo: true } }))?.transactionNo
            : undefined;
        // The fund may have changed since submission (closure initiated or cancelled, turnover done).
        const fundCheckType = context.header.referenceType;
        if ((fundCheckType === 'PCV' || fundCheckType === 'RF' || fundCheckType === 'PRCS') && this.fundLifecycle)
          await this.fundLifecycle.assertFundAllowsApproval(tx, fundCheckType, context.header.referenceId);
        await this.syncApprovedSourceTransaction(tx, context.header, user.id, now);
        if (context.header.referenceType === PostDatedCheckReferenceType) await endReleasedCheckCustody(tx, companyId, context.header.referenceId);
        // An approved Existing Fund opening adopts its vouchers and activates the fund (no payment, no journal).
        if (context.header.referenceType === FundOpeningReferenceType) {
          if (!this.fundOpening) throw new BadRequestException('Fund openings cannot be approved here.');
          await this.fundOpening.activate(tx, user, context.header.referenceId, now);
        }
        if (context.header.referenceType === FundLimitReferenceType) {
          if (!this.fundLimit) throw new BadRequestException('Authorized Fund Amount requests cannot be approved here.');
          await this.fundLimit.approve(tx, user, context.header.referenceId);
        }
        if (invoiceNumberBefore !== undefined) {
          const approvedInvoice = await tx.salesInvoice.findFirst({ where: { companyId, id: context.header.referenceId }, select: { transactionNo: true } });
          await setSalesInvoiceJournalStatus(tx, companyId, context.header.referenceId, 'Posted', approvedInvoice?.transactionNo);
          // Issuance audit: the official SI No from the configured series replaces the temporary number.
          const issued = await tx.salesInvoice.findFirst({
            where: { companyId, id: context.header.referenceId },
            select: { transactionNo: true, status: true },
          });
          if (issued && issued.transactionNo !== invoiceNumberBefore) {
            await this.core.createAuditLog({
              data: {
                actorUserId: user.id,
                companyId,
                action: 'NUMBER_ISSUED',
                entityType: 'SalesInvoice',
                entityId: context.header.referenceId.toString(),
                metadata: {
                  description: `SI No ${issued.transactionNo} issued (was ${invoiceNumberBefore}).`,
                  module: 'Sales Invoice',
                  referenceNo: issued.transactionNo,
                  status: issued.status,
                },
              },
            });
          }
        }
        const settlementType = context.header.referenceType;
        if (settlementType === 'CV' || settlementType === 'DV' || settlementType === 'AR' || settlementType === 'CR' || settlementType === 'OR')
          await this.cashAdvanceSettlement.validateLinkedSettlement(tx, user, settlementType, context.header.referenceId);
        // An approved (posted) fund payment without checks funds the fund at once.
        if (settlementType === 'CV' || settlementType === 'DV') await this.fundLifecycle?.syncForVoucher(tx, user, settlementType, context.header.referenceId);
        // An approved PCV/RF reserves fund cash and an approved PCR/RFR is pending replenishment: refresh the fund's balance snapshot.
        if ((settlementType === 'PCV' || settlementType === 'RF' || settlementType === 'PCR' || settlementType === 'RFR') && this.fundLifecycle) {
          const where = { id: context.header.referenceId };
          const select = { fundId: true, transactionNo: true } as const;
          const voucher =
            settlementType === 'PCV'
              ? await tx.pettyCashVoucher.findUnique({ where, select })
              : settlementType === 'RF'
                ? await tx.revolvingFund.findUnique({ where, select })
                : settlementType === 'PCR'
                  ? await tx.pettyCashReplenishment.findUnique({ where, select })
                  : await tx.revolvingFundReplenishment.findUnique({ where, select });
          if (voucher?.fundId) await this.fundLifecycle.syncFund(tx, user, companyId, voucher.fundId, `${settlementType} ${voucher.transactionNo}`);
        }
        // An approved (posted) fund return or count sheet settlement moves fund cash: re-check it and refresh the fund.
        if ((settlementType === 'AR' || settlementType === 'CR' || settlementType === 'OR' || settlementType === 'JV') && this.fundLifecycle) {
          await this.fundLifecycle.checkFundDocumentLink(tx, settlementType, context.header.referenceId, { isSubmission: true });
          await this.fundLifecycle.syncForFundDocument(tx, user, settlementType, context.header.referenceId);
        }
        if (settlementType === 'JV') {
          const voucher = await tx.journalVoucher.findFirst({
            where: { id: context.header.referenceId, companyId },
            select: { branchUnitId: true, cvId: true, dvId: true },
          });
          if (voucher?.cvId || voucher?.dvId) await this.cashAdvanceSettlement.autoCloseAfterLiquidation(tx, user, voucher);
        }
      }
      await this.core.createAuditLog({
        data: {
          actorUserId: user.id,
          companyId,
          action: 'APPROVED',
          entityType: `Transaction:${context.header.referenceType}`,
          entityId: context.header.referenceId.toString(),
          metadata: { label: 'Approved', moduleId: context.header.referenceType, referenceNo: context.displayReferenceNo, remarks, ...amountAudit },
        },
      });
      const auditTarget = getApprovalAuditTarget(context.header.referenceType);
      if (auditTarget) {
        await this.core.createAuditLog({
          data: {
            actorUserId: user.id,
            companyId,
            action: 'APPROVE',
            entityType: auditTarget.entityType,
            entityId: context.header.referenceId.toString(),
            metadata: {
              description: approvedAmount
                ? `Approved ${approvedAmount.toFixed(2)} of requested ${context.amount.toFixed(2)} for ${auditTarget.module} ${context.displayReferenceNo}.`
                : `Approval recorded for ${auditTarget.module} ${context.displayReferenceNo}.`,
              module: auditTarget.module,
              referenceNo: context.displayReferenceNo,
              remarks: remarks ?? null,
              approvalComplete: willComplete,
              ...amountAudit,
            },
          },
        });
      }
      return willComplete ? this.notifyRequesterOfDecision(tx, context, companyId, 'approved', remarks) : null;
    });
    this.emitDecisionSignals(requesterUserId, companyId, context.header.referenceType);

    return this.mapUpdatedApprovalTransaction(context, user.id);
  }

  async disapproveTransaction(user: AuthUser, transactionId: string, dto: ApprovalTransactionActionDto = {}) {
    const companyId = this.getCompanyContext(user);
    const context = await this.getApprovalContextForAction(user, companyId, transactionId);
    const remarks = normalizeApprovalActionRemarks(dto.remarks);
    const approvers = [...context.progress.approvers].sort((first, second) => first.sequence - second.sequence);
    const currentApprover = approvers.find((approver) => approver.status !== ApprovalStatusApproved);
    const selectedApprover = approvers.find((approver) => approver.userId === user.id);
    const isSequential = isSequentialApprovalRule(context.rule);

    this.assertUserCanAct({
      action: 'disapprove',
      currentApprover,
      isSequential,
      selectedApprover,
    });
    await this.assertApproverStillHasAccess(user, companyId, context.header.referenceType);

    const now = new Date();

    const requesterUserId = await this.prisma.$transaction(async (tx) => {
      const approvalTx = this.approvalDb(tx);
      if (context.header.referenceType === PostDatedCheckReferenceType) await this.lockPostDatedCheckDecision(tx, context, user.id, 'disapprove');

      await approvalTx.approvalTransactionApprover.update({
        where: {
          transactionId_userId: {
            transactionId: context.progress.id,
            userId: user.id,
          },
        },
        data: {
          approvedAt: now,
          remarks,
          status: ApprovalStatusDisapproved,
        },
      });

      await approvalTx.approvalTransaction.update({
        where: {
          id: context.progress.id,
        },
        data: {
          status: ApprovalStatusDisapproved,
        },
      });

      await this.syncDisapprovedSourceTransaction(tx, context.header, user.id, now);
      await this.core.createAuditLog({
        data: {
          actorUserId: user.id,
          companyId,
          action: 'DISAPPROVED',
          entityType: `Transaction:${context.header.referenceType}`,
          entityId: context.header.referenceId.toString(),
          metadata: { label: 'Disapproved', moduleId: context.header.referenceType, referenceNo: context.displayReferenceNo, remarks },
        },
      });
      const auditTarget = getApprovalAuditTarget(context.header.referenceType);
      if (auditTarget) {
        await this.core.createAuditLog({
          data: {
            actorUserId: user.id,
            companyId,
            action: 'DISAPPROVE',
            entityType: auditTarget.entityType,
            entityId: context.header.referenceId.toString(),
            metadata: {
              description: `${auditTarget.module} ${context.displayReferenceNo} was disapproved.`,
              module: auditTarget.module,
              referenceNo: context.displayReferenceNo,
              remarks: remarks ?? null,
            },
          },
        });
      }
      return this.notifyRequesterOfDecision(tx, context, companyId, 'rejected', remarks);
    });
    this.emitDecisionSignals(requesterUserId, companyId, context.header.referenceType);

    return this.mapUpdatedApprovalTransaction(context, user.id);
  }

  async returnForRevision(user: AuthUser, transactionId: string, dto: ApprovalTransactionActionDto = {}) {
    const companyId = this.getCompanyContext(user);
    const context = await this.getApprovalContextForAction(user, companyId, transactionId);
    const remarks = normalizeApprovalActionRemarks(dto.remarks);
    if (!remarks) throw new BadRequestException('Add a remark before returning this transaction for revision.');

    const approvers = [...context.progress.approvers].sort((first, second) => first.sequence - second.sequence);
    const currentApprover = approvers.find((approver) => approver.status !== ApprovalStatusApproved);
    const selectedApprover = approvers.find((approver) => approver.userId === user.id);
    this.assertUserCanAct({
      action: 'return',
      currentApprover,
      isSequential: isSequentialApprovalRule(context.rule),
      selectedApprover,
    });
    await this.assertApproverStillHasAccess(user, companyId, context.header.referenceType);

    const now = new Date();
    const requesterUserId = await this.prisma.$transaction(async (tx) => {
      const approvalTx = this.approvalDb(tx);
      if (context.header.referenceType === PostDatedCheckReferenceType) await this.lockPostDatedCheckDecision(tx, context, user.id, 'return');
      await approvalTx.approvalTransactionApprover.update({
        where: { transactionId_userId: { transactionId: context.progress.id, userId: user.id } },
        data: { approvedAt: now, remarks, status: ApprovalStatusReturnedForRevision },
      });
      await approvalTx.approvalTransaction.update({
        where: { id: context.progress.id },
        data: { status: ApprovalStatusDraft },
      });

      await this.syncReturnedSourceTransaction(tx, context.header, user.id, now);
      await this.core.createAuditLog({
        data: {
          actorUserId: user.id,
          companyId,
          action: 'RETURNED_FOR_REVISION',
          entityType: `Transaction:${context.header.referenceType}`,
          entityId: context.header.referenceId.toString(),
          metadata: {
            label: 'Returned for Revision',
            moduleId: context.header.referenceType,
            referenceNo: context.displayReferenceNo,
            remarks,
          },
        },
      });
      const auditTarget = getApprovalAuditTarget(context.header.referenceType);
      if (auditTarget) {
        await this.core.createAuditLog({
          data: {
            actorUserId: user.id,
            companyId,
            action: 'RETURN_FOR_REVISION',
            entityType: auditTarget.entityType,
            entityId: context.header.referenceId.toString(),
            metadata: {
              description: `${auditTarget.module} ${context.displayReferenceNo} was returned for revision.`,
              module: auditTarget.module,
              referenceNo: context.displayReferenceNo,
              remarks,
            },
          },
        });
      }
      return this.notifyRequesterOfDecision(tx, context, companyId, 'returned', remarks);
    });
    this.emitDecisionSignals(requesterUserId, companyId, context.header.referenceType);

    return this.mapUpdatedApprovalTransaction(context, user.id);
  }

  private async notifyRequesterOfDecision(
    tx: Prisma.TransactionClient,
    context: ApprovalContext,
    companyId: number,
    outcome: 'approved' | 'rejected' | 'returned',
    remarks: string | null,
  ): Promise<number | null> {
    const auditTarget = getApprovalAuditTarget(context.header.referenceType);
    if (!auditTarget) return null;

    const creationEvents = await this.core.findManyAuditLogs({
      where: {
        companyId,
        entityType: auditTarget.entityType,
        entityId: context.header.referenceId.toString(),
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const requesterUserId = creationEvents.find((event) => event.action.trim().toUpperCase().startsWith('CREATE'))?.actorUserId;
    if (typeof requesterUserId !== 'number') return null;

    const titleByOutcome = {
      approved: 'Approval completed',
      rejected: 'Request disapproved',
      returned: 'Request returned for revision',
    } as const;
    const verbByOutcome = {
      approved: 'was approved',
      rejected: 'was disapproved',
      returned: 'was returned for revision',
    } as const;
    const reason = remarks?.trim();
    const body = `${auditTarget.module} ${context.displayReferenceNo} ${verbByOutcome[outcome]}.${reason ? ` Remarks: ${reason}` : ''}`.slice(0, 500);

    await tx.$executeRaw(Prisma.sql`
      INSERT INTO user_notifications
        (id, company_id, user_id, title, body, module_scope, reference_id, is_read, created_at)
      VALUES
        (${randomUUID()}::uuid, ${companyId}, ${requesterUserId}, ${titleByOutcome[outcome]}, ${body},
          ${context.header.referenceType}, ${context.header.referenceId.toString()}, FALSE, CURRENT_TIMESTAMP)
    `);
    return requesterUserId;
  }

  // Call only after the decision transaction has resolved, so a rolled-back decision never signals.
  private emitDecisionSignals(requesterUserId: number | null, companyId: number, moduleScope: string) {
    if (requesterUserId !== null) this.realtime.emit(RealtimeRooms.user(requesterUserId), 'notifications.changed', { source: 'approval' });
    this.realtime.emit(RealtimeRooms.company(companyId), 'approvals.changed', { moduleScope });
  }

  private async assertTransactionModuleExists(moduleCode: string) {
    const module = await this.core.findFirstModule({
      where: {
        code: moduleCode,
        OR: TransactionModuleTypeWhere,
        isActive: true,
      },
      select: {
        id: true,
      },
    });

    if (!module) {
      throw new BadRequestException('Select a valid transaction module.');
    }
  }

  private async assertApproversBelongToCompany(companyId: number, dto: UpsertApprovalWorkflowDto) {
    const approverIds = [...new Set(dto.stages.flatMap((stage) => stage.approverIds))];
    const users = await this.core.findManyUsers({
      where: {
        id: {
          in: approverIds,
        },
        memberships: {
          some: {
            companyId,
          },
        },
      },
      select: {
        id: true,
      },
    });

    if (users.length !== approverIds.length) {
      const existingUserIds = new Set(users.map((approver) => approver.id));
      const missingIds = approverIds.filter((approverId) => !existingUserIds.has(approverId));

      throw new BadRequestException(`Approver user ids do not belong to this company: ${missingIds.join(', ')}`);
    }
  }

  private getCompanyContext(user: AuthUser) {
    if (!user.companyId) {
      throw new ForbiddenException('An active company context is required.');
    }

    return user.companyId;
  }

  private async findPendingJournalHeaders(companyId: number) {
    const db = this.approvalDb(this.prisma);

    const headers = (await db.journalEntryHeader.findMany({
      where: {
        companyId,
        referenceType: {
          in: JournalBackedApprovalSourceScopes,
        },
        OR: [{ status: ApprovalStatusForApproval }, { referenceType: 'BILL', status: ApprovalStatusDraft }],
      },
      select: JournalEntryHeaderSelect,
      orderBy: [
        {
          transactionDate: 'desc',
        },
        {
          id: 'desc',
        },
      ],
    })) as JournalEntryHeaderPayload[];

    const billingIds = headers.filter((header) => header.referenceType === 'BILL').map((header) => header.referenceId);
    if (!billingIds.length) return headers;

    const billings = (await db.billing.findMany({
      where: {
        companyId,
        deletedAt: null,
        id: { in: billingIds },
        status: { in: [BillingStatus.DRAFT, BillingStatus.FOR_APPROVAL] },
      },
      select: { id: true },
    })) as Array<{ id: bigint }>;
    const liveBillingIds = new Set(billings.map((billing) => billing.id.toString()));

    return headers.filter((header) => header.referenceType !== 'BILL' || liveBillingIds.has(header.referenceId.toString()));
  }

  private async findPendingPettyCashVouchers(companyId: number) {
    const db = this.approvalDb(this.prisma);
    const vouchers = (await db.pettyCashVoucher.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: PettyCashVoucherStatus.FOR_APPROVAL,
      },
      select: {
        amount: true,
        companyId: true,
        branchUnitId: true,
        createdAt: true,
        documentDate: true,
        id: true,
        remarks: true,
        status: true,
        transactionNo: true,
      },
      orderBy: [{ documentDate: 'desc' }, { id: 'desc' }],
    })) as PettyCashVoucherApprovalSource[];

    return vouchers.map(
      (voucher): JournalEntryHeaderPayload => ({
        branchUnitId: voucher.branchUnitId ?? null,
        companyId: voucher.companyId,
        createdAt: voucher.createdAt,
        id: voucher.id,
        isJournalEntryBacked: false,
        jeno: 0n,
        remarks: voucher.remarks,
        referenceId: voucher.id,
        referenceNo: voucher.transactionNo,
        referenceType: PettyCashVoucherReferenceType,
        status: ApprovalStatusForApproval,
        totalDebit: voucher.amount,
        transactionDate: voucher.documentDate,
      }),
    );
  }

  private async findPendingPettyCashReplenishments(companyId: number) {
    const db = this.approvalDb(this.prisma);
    const replenishments = (await db.pettyCashReplenishment.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: PettyCashReplenishmentStatus.FOR_APPROVAL,
      },
      select: {
        amount: true,
        companyId: true,
        branchUnitId: true,
        createdAt: true,
        documentDate: true,
        id: true,
        remarks: true,
        status: true,
        transactionNo: true,
      },
      orderBy: [{ documentDate: 'desc' }, { id: 'desc' }],
    })) as PettyCashReplenishmentApprovalSource[];

    return replenishments.map(
      (replenishment): JournalEntryHeaderPayload => ({
        branchUnitId: replenishment.branchUnitId ?? null,
        companyId: replenishment.companyId,
        createdAt: replenishment.createdAt,
        id: replenishment.id,
        isJournalEntryBacked: false,
        jeno: 0n,
        remarks: replenishment.remarks,
        referenceId: replenishment.id,
        referenceNo: replenishment.transactionNo,
        referenceType: PettyCashReplenishmentReferenceType,
        status: ApprovalStatusForApproval,
        totalDebit: replenishment.amount,
        transactionDate: replenishment.documentDate,
      }),
    );
  }

  private async findPendingRequestForPayments(companyId: number) {
    const db = this.approvalDb(this.prisma);
    const requests = (await db.requestForPayment.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: RequestForPaymentStatus.FOR_APPROVAL,
      },
      select: {
        amount: true,
        branchUnitId: true,
        companyId: true,
        createdAt: true,
        documentDate: true,
        id: true,
        remarks: true,
        status: true,
        transactionNo: true,
      },
      orderBy: [{ documentDate: 'desc' }, { id: 'desc' }],
    })) as RequestForPaymentApprovalSource[];

    return requests.map((request) => mapRequestForPaymentApprovalHeader(request));
  }

  private async findPendingRevolvingFunds(companyId: number) {
    const db = this.approvalDb(this.prisma);
    const funds = (await db.revolvingFund.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: RevolvingFundStatus.FOR_APPROVAL,
      },
      select: {
        amount: true,
        companyId: true,
        createdAt: true,
        documentDate: true,
        id: true,
        remarks: true,
        status: true,
        transactionNo: true,
      },
      orderBy: [{ documentDate: 'desc' }, { id: 'desc' }],
    })) as RevolvingFundApprovalSource[];

    return funds.map(
      (fund): JournalEntryHeaderPayload => ({
        branchUnitId: null,
        companyId: fund.companyId,
        createdAt: fund.createdAt,
        id: fund.id,
        isJournalEntryBacked: false,
        jeno: 0n,
        remarks: fund.remarks,
        referenceId: fund.id,
        referenceNo: fund.transactionNo,
        referenceType: RevolvingFundReferenceType,
        status: ApprovalStatusForApproval,
        totalDebit: fund.amount,
        transactionDate: fund.documentDate,
      }),
    );
  }

  private async findPendingFundLimitRequests(companyId: number) {
    const db = this.approvalDb(this.prisma);
    const requests = (await db.fundLimitRequest.findMany({
      where: { companyId, status: FundLimitRequestStatus.FOR_APPROVAL },
      select: FundLimitApprovalSelect,
      orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }],
    })) as FundLimitApprovalSource[];
    return requests.map((request) => mapFundLimitApprovalHeader(request));
  }

  private async assertPostDatedCheckAccess(user: AuthUser, companyId: number, registryId: string) {
    const registry = (await this.approvalDb(this.prisma).postDatedCheckRegistry.findFirst({
      where: { id: parsePositiveBigIntId(registryId), companyId },
      select: { branchUnitId: true },
    })) as { branchUnitId: number } | null;
    if (!registry) throw new NotFoundException('Post Dated Check not found.');
    assertPostDatedCheckBranchAccess(user, companyId, registry.branchUnitId);
  }

  private async findPendingPostDatedChecks(user: AuthUser, companyId: number) {
    const db = this.approvalDb(this.prisma);
    const branchIds = getPostDatedCheckBranchIds(user, companyId);
    const registries = (await db.postDatedCheckRegistry.findMany({
      where: { companyId, status: PostDatedCheckStatus.FOR_APPROVAL, ...(branchIds ? { branchUnitId: { in: branchIds } } : {}) },
      select: PostDatedCheckApprovalSelect,
      orderBy: [{ registryDate: 'desc' }, { id: 'desc' }],
    })) as PostDatedCheckApprovalSource[];
    return registries.map((registry) => mapPostDatedCheckApprovalHeader(registry));
  }

  private async lockPostDatedCheckDecision(
    tx: Prisma.TransactionClient,
    context: ApprovalContext,
    userId: number,
    action: 'approve' | 'disapprove' | 'return',
  ): Promise<ApprovalTransactionApproverPayload[]> {
    const { companyId, referenceId } = context.header;
    const claimed = await tx.postDatedCheckRegistry.updateMany({
      where: { id: referenceId, companyId, status: PostDatedCheckStatus.FOR_APPROVAL, totalAmount: context.amount },
      data: { updatedByUserId: userId },
    });
    const progress = (await this.approvalDb(tx).approvalTransaction.findFirst({
      where: { id: context.progress.id, companyId, status: ApprovalStatusForApproval },
      include: ApprovalTransactionInclude,
    })) as ApprovalTransactionPayload | null;
    if (claimed.count !== 1 || !progress) throw new ConflictException('Post Dated Check changed. Refresh and try again.');

    const approvers = [...progress.approvers].sort((first, second) => first.sequence - second.sequence);
    this.assertUserCanAct({
      action,
      currentApprover: approvers.find((approver) => approver.status !== ApprovalStatusApproved),
      isSequential: isSequentialApprovalRule(context.rule),
      selectedApprover: approvers.find((approver) => approver.userId === userId),
    });
    return approvers;
  }

  private async findPendingFundOpenings(companyId: number) {
    const db = this.approvalDb(this.prisma);
    const openings = (await db.fundOpening.findMany({
      where: { companyId, status: FundOpeningStatus.FOR_APPROVAL },
      select: FundOpeningApprovalSelect,
      orderBy: [{ openingCutoffAt: 'desc' }, { id: 'desc' }],
    })) as FundOpeningApprovalSource[];
    return openings.map((opening) => mapFundOpeningApprovalHeader(opening));
  }

  private async findPendingPcfRfCountSheets(companyId: number) {
    const db = this.approvalDb(this.prisma);
    const sheets = (await db.pcfRfCountSheet.findMany({
      where: { companyId, deletedAt: null, status: PcfRfCountSheetStatus.FOR_APPROVAL },
      select: PcfRfCountSheetApprovalSelect,
      orderBy: [{ countDate: 'desc' }, { id: 'desc' }],
    })) as PcfRfCountSheetApprovalSource[];

    return sheets.map((sheet) => mapPcfRfCountSheetApprovalHeader(sheet));
  }

  private async findPendingRevolvingFundReplenishments(companyId: number) {
    const db = this.approvalDb(this.prisma);
    const replenishments = (await db.revolvingFundReplenishment.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: RevolvingFundReplenishmentStatus.FOR_APPROVAL,
      },
      select: {
        amount: true,
        companyId: true,
        createdAt: true,
        documentDate: true,
        id: true,
        remarks: true,
        status: true,
        transactionNo: true,
      },
      orderBy: [{ documentDate: 'desc' }, { id: 'desc' }],
    })) as RevolvingFundReplenishmentApprovalSource[];

    return replenishments.map(
      (replenishment): JournalEntryHeaderPayload => ({
        branchUnitId: null,
        companyId: replenishment.companyId,
        createdAt: replenishment.createdAt,
        id: replenishment.id,
        isJournalEntryBacked: false,
        jeno: 0n,
        remarks: replenishment.remarks,
        referenceId: replenishment.id,
        referenceNo: replenishment.transactionNo,
        referenceType: RevolvingFundReplenishmentReferenceType,
        status: ApprovalStatusForApproval,
        totalDebit: replenishment.amount,
        transactionDate: replenishment.documentDate,
      }),
    );
  }

  private async findPendingAdvancesToSuppliers(companyId: number) {
    const db = this.approvalDb(this.prisma);
    const advances = (await db.advancesToSupplier.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: AdvancesToSuppliers.FOR_APPROVAL,
      },
      select: {
        amount: true,
        companyId: true,
        createdAt: true,
        documentDate: true,
        id: true,
        remarks: true,
        status: true,
        transactionNo: true,
      },
      orderBy: [{ documentDate: 'desc' }, { id: 'desc' }],
    })) as AdvanceToSupplierApprovalSource[];

    return advances.map(
      (advance): JournalEntryHeaderPayload => ({
        branchUnitId: null,
        companyId: advance.companyId,
        createdAt: advance.createdAt,
        id: advance.id,
        isJournalEntryBacked: false,
        jeno: 0n,
        remarks: advance.remarks,
        referenceId: advance.id,
        referenceNo: advance.transactionNo,
        referenceType: AdvancesToSuppliersReferenceType,
        status: ApprovalStatusForApproval,
        totalDebit: advance.amount,
        transactionDate: advance.documentDate,
      }),
    );
  }

  private async findPendingCashAdvances(companyId: number) {
    const db = this.approvalDb(this.prisma);
    const advances = (await db.cashAdvance.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: CashAdvanceStatus.FOR_APPROVAL,
      },
      select: {
        amount: true,
        branchUnitId: true,
        companyId: true,
        createdAt: true,
        documentDate: true,
        id: true,
        remarks: true,
        status: true,
        transactionNo: true,
      },
      orderBy: [{ documentDate: 'desc' }, { id: 'desc' }],
    })) as CashAdvanceApprovalSource[];

    const groups = new Map<string, CashAdvanceApprovalSource[]>();
    for (const advance of advances) {
      const batchNo = getBatchTransNo(advance.transactionNo);
      const existing = groups.get(batchNo);
      if (existing) {
        existing.push(advance);
      } else {
        groups.set(batchNo, [advance]);
      }
    }

    const headers: JournalEntryHeaderPayload[] = [];
    for (const [batchNo, batchRows] of groups.entries()) {
      const first = batchRows[0];
      const totalAmount = batchRows.reduce((sum, row) => sum.plus(new Prisma.Decimal(row.amount)), new Prisma.Decimal(0));

      headers.push({
        branchUnitId: first.branchUnitId ?? null,
        companyId: first.companyId,
        createdAt: first.createdAt,
        id: first.id,
        isJournalEntryBacked: false,
        jeno: 0n,
        remarks: first.remarks,
        referenceId: first.id,
        referenceNo: batchNo,
        referenceType: CashAdvanceReferenceType,
        status: ApprovalStatusForApproval,
        totalDebit: totalAmount,
        transactionDate: first.documentDate,
      });
    }

    return headers;
  }

  private async findPendingPurchaseRequests(companyId: number) {
    const db = this.approvalDb(this.prisma);
    const requests = (await db.purchaseRequest.findMany({
      where: { companyId, deletedAt: null, status: 'FOR_APPROVAL' },
      select: {
        branchUnitId: true,
        companyId: true,
        createdAt: true,
        id: true,
        prDate: true,
        remarks: true,
        status: true,
        transNo: true,
        entries: { select: { qty: true, cost: true } },
      },
      orderBy: [{ prDate: 'desc' }, { id: 'desc' }],
    })) as PurchaseRequestApprovalSource[];

    return requests.map(
      (request) =>
        ({
          branchUnitId: request.branchUnitId,
          companyId: request.companyId,
          createdAt: request.createdAt,
          id: request.id,
          isJournalEntryBacked: false,
          jeno: 0n,
          remarks: request.remarks,
          referenceId: request.id,
          referenceNo: request.transNo,
          referenceType: PurchaseRequestReferenceType,
          sourceStatus: request.status,
          status: ApprovalStatusForApproval,
          totalDebit: request.entries.reduce((sum, entry) => sum.plus(new Prisma.Decimal(entry.qty).times(entry.cost)), new Prisma.Decimal(0)),
          transactionDate: request.prDate,
        }) satisfies JournalEntryHeaderPayload,
    );
  }

  private async findPendingPurchaseOrders(companyId: number) {
    const db = this.approvalDb(this.prisma);
    const orders = (await db.purchaseOrder.findMany({
      where: { companyId, deletedAt: null, status: { in: ['DRAFT', 'FOR_APPROVAL'] } },
      select: {
        branchUnitId: true,
        companyId: true,
        createdAt: true,
        entries: { select: { netAmount: true } },
        id: true,
        poDate: true,
        remarks: true,
        status: true,
        transNo: true,
      },
      orderBy: [{ poDate: 'desc' }, { id: 'desc' }],
    })) as PurchaseOrderApprovalSource[];

    return orders.map(
      (order) =>
        ({
          branchUnitId: order.branchUnitId,
          companyId: order.companyId,
          createdAt: order.createdAt,
          id: order.id,
          isJournalEntryBacked: false,
          jeno: 0n,
          remarks: order.remarks,
          referenceId: order.id,
          referenceNo: order.transNo,
          referenceType: PurchaseOrderReferenceType,
          sourceStatus: order.status,
          status: ApprovalStatusForApproval,
          totalDebit: order.entries.reduce((sum, entry) => sum.plus(entry.netAmount), new Prisma.Decimal(0)),
          transactionDate: order.poDate,
        }) satisfies JournalEntryHeaderPayload,
    );
  }

  private async findPendingSalesQuotations(companyId: number) {
    const db = this.approvalDb(this.prisma);
    const quotations = (await db.salesQuotation.findMany({
      where: { companyId, deletedAt: null, status: { in: ['DRAFT', 'Draft', 'FOR_APPROVAL', 'For Approval', 'Open'] } },
      select: {
        branchUnitId: true,
        companyId: true,
        createdAt: true,
        formValues: true,
        grossAmount: true,
        id: true,
        quotationDate: true,
        status: true,
        transactionNo: true,
      },
      orderBy: [{ quotationDate: 'desc' }, { id: 'desc' }],
    })) as SalesQuotationApprovalSource[];

    return quotations.map((quotation) => {
      const formValues = quotation.formValues as Record<string, unknown>;
      return {
        branchUnitId: quotation.branchUnitId,
        companyId: quotation.companyId,
        createdAt: quotation.createdAt,
        id: quotation.id,
        isJournalEntryBacked: false,
        jeno: 0n,
        remarks: typeof formValues.remarks === 'string' ? formValues.remarks : null,
        referenceId: quotation.id,
        referenceNo: quotation.transactionNo,
        referenceType: SalesQuotationReferenceType,
        sourceStatus: quotation.status,
        status: ApprovalStatusForApproval,
        totalDebit: quotation.grossAmount,
        transactionDate: quotation.quotationDate,
      } satisfies JournalEntryHeaderPayload;
    });
  }

  private async findPendingServiceQuotations(companyId: number) {
    const db = this.approvalDb(this.prisma);
    const quotations = (await db.serviceQuotation.findMany({
      where: { companyId, deletedAt: null, status: { in: ['DRAFT', 'Draft', 'FOR_APPROVAL', 'For Approval'] } },
      select: {
        branchUnitId: true,
        companyId: true,
        createdAt: true,
        formValues: true,
        grossAmount: true,
        id: true,
        quotationDate: true,
        status: true,
        transactionNo: true,
      },
      orderBy: [{ quotationDate: 'desc' }, { id: 'desc' }],
    })) as SalesQuotationApprovalSource[];
    return quotations.map((quotation) => {
      const formValues = quotation.formValues as Record<string, unknown>;
      return {
        branchUnitId: quotation.branchUnitId,
        companyId: quotation.companyId,
        createdAt: quotation.createdAt,
        id: quotation.id,
        isJournalEntryBacked: false,
        jeno: 0n,
        remarks: typeof formValues.remarks === 'string' ? formValues.remarks : null,
        referenceId: quotation.id,
        referenceNo: quotation.transactionNo,
        referenceType: ServiceQuotationReferenceType,
        sourceStatus: quotation.status,
        status: ApprovalStatusForApproval,
        totalDebit: quotation.grossAmount,
        transactionDate: quotation.quotationDate,
      } satisfies JournalEntryHeaderPayload;
    });
  }

  // Same listing rule as Service Quotation: Draft and For Approval invoices appear for approvers.
  private async findPendingServiceInvoices(companyId: number) {
    const db = this.approvalDb(this.prisma);
    const invoices = (await db.serviceInvoice.findMany({
      where: { companyId, deletedAt: null, status: { in: [ServiceInvoiceStatus.DRAFT, ServiceInvoiceStatus.FOR_APPROVAL] } },
      select: ServiceInvoiceApprovalSourceSelect,
      orderBy: [{ documentDate: 'desc' }, { id: 'desc' }],
    })) as ServiceInvoiceApprovalSource[];
    return invoices.map(mapServiceInvoiceApprovalHeader);
  }

  private async findPendingSalesOrders(companyId: number) {
    const db = this.approvalDb(this.prisma);
    const orders = (await db.salesOrder.findMany({
      where: { companyId, deletedAt: null, status: { in: ['DRAFT', 'Draft', 'FOR_APPROVAL', 'For Approval', 'Open'] } },
      select: {
        branchUnitId: true,
        companyId: true,
        createdAt: true,
        formValues: true,
        grossAmount: true,
        id: true,
        orderDate: true,
        status: true,
        transactionNo: true,
      },
      orderBy: [{ orderDate: 'desc' }, { id: 'desc' }],
    })) as SalesOrderApprovalSource[];

    return orders.map((order) => {
      const formValues = order.formValues as Record<string, unknown>;
      return {
        branchUnitId: order.branchUnitId,
        companyId: order.companyId,
        createdAt: order.createdAt,
        id: order.id,
        isJournalEntryBacked: false,
        jeno: 0n,
        remarks: typeof formValues.remarks === 'string' ? formValues.remarks : null,
        referenceId: order.id,
        referenceNo: order.transactionNo,
        referenceType: SalesOrderReferenceType,
        sourceStatus: order.status,
        status: ApprovalStatusForApproval,
        totalDebit: order.grossAmount,
        transactionDate: order.orderDate,
      } satisfies JournalEntryHeaderPayload;
    });
  }

  private async findPendingSalesInvoices(companyId: number) {
    const db = this.approvalDb(this.prisma);
    const invoices = (await db.salesInvoice.findMany({
      where: { companyId, deletedAt: null, status: { in: ['Draft', 'Pending', 'For Approval', 'FOR_APPROVAL'] } },
      select: {
        branchUnitId: true,
        companyId: true,
        createdAt: true,
        grossAmount: true,
        id: true,
        invoiceDate: true,
        remarks: true,
        transactionNo: true,
      },
      orderBy: [{ invoiceDate: 'desc' }, { id: 'desc' }],
    })) as SalesInvoiceApprovalSource[];

    return invoices.map(
      (invoice) =>
        ({
          branchUnitId: invoice.branchUnitId,
          companyId: invoice.companyId,
          createdAt: invoice.createdAt,
          id: invoice.id,
          isJournalEntryBacked: false,
          jeno: 0n,
          remarks: invoice.remarks,
          referenceId: invoice.id,
          referenceNo: invoice.transactionNo,
          referenceType: 'SALE',
          sourceStatus: invoice.status,
          status: ApprovalStatusForApproval,
          totalDebit: invoice.grossAmount,
          transactionDate: invoice.invoiceDate,
        }) satisfies JournalEntryHeaderPayload,
    );
  }

  private async findPendingDeliveryReceipts(companyId: number) {
    const db = this.approvalDb(this.prisma);
    const receipts = (await db.deliveryReceipt.findMany({
      where: { companyId, deletedAt: null, status: { in: ['Draft', 'For Approval'] } },
      select: {
        branchUnitId: true,
        companyId: true,
        createdAt: true,
        documentDate: true,
        formValues: true,
        id: true,
        remarks: true,
        salesOrder: { select: { grossAmount: true } },
        salesOrderLinks: { select: { salesOrder: { select: { grossAmount: true } } } },
        status: true,
        transactionNo: true,
      },
      orderBy: [{ documentDate: 'desc' }, { id: 'desc' }],
    })) as DeliveryReceiptApprovalSource[];

    return receipts.map(
      (receipt) =>
        ({
          branchUnitId: receipt.branchUnitId,
          companyId: receipt.companyId,
          createdAt: receipt.createdAt,
          id: receipt.id,
          isJournalEntryBacked: false,
          jeno: 0n,
          remarks: receipt.remarks,
          referenceId: receipt.id,
          referenceNo: receipt.transactionNo,
          referenceType: 'DR',
          sourceStatus: receipt.status,
          status: ApprovalStatusForApproval,
          totalDebit: deliveryReceiptApprovalAmount(receipt),
          transactionDate: receipt.documentDate,
        }) satisfies JournalEntryHeaderPayload,
    );
  }

  private async findPendingDisbursementVouchers(companyId: number) {
    const db = this.approvalDb(this.prisma);
    const vouchers = (await db.disbursementVoucher.findMany({
      where: {
        companyId,
        deletedAt: null,
        status: DisbursementVoucherStatus.FOR_APPROVAL,
      },
      select: {
        amount: true,
        branchUnitId: true,
        companyId: true,
        createdAt: true,
        id: true,
        remarks: true,
        documentDate: true,
        transactionNo: true,
      },
      orderBy: [{ documentDate: 'desc' }, { id: 'desc' }],
    })) as DisbursementVoucherApprovalSource[];

    return vouchers.map(
      (voucher) =>
        ({
          branchUnitId: voucher.branchUnitId,
          companyId: voucher.companyId,
          createdAt: voucher.createdAt,
          id: voucher.id,
          isJournalEntryBacked: false,
          jeno: 0n,
          remarks: voucher.remarks,
          referenceId: voucher.id,
          referenceNo: voucher.transactionNo,
          referenceType: DisbursementVoucherReferenceType,
          status: ApprovalStatusForApproval,
          totalDebit: voucher.amount,
          transactionDate: voucher.documentDate,
        }) satisfies JournalEntryHeaderPayload,
    );
  }

  private async findActiveRulesByScope(companyId: number, scopes: string[], client: unknown = this.prisma) {
    if (!scopes.length) {
      return new Map<string, ApprovalRulePayload[]>();
    }

    const db = this.approvalDb(client);
    const rules = (await db.approvalRule.findMany({
      where: {
        companyId,
        moduleScope: {
          in: scopes,
        },
        status: 'Active',
      },
      include: ApprovalRuleInclude,
      orderBy: [
        {
          moduleScope: 'asc',
        },
        {
          routeName: 'asc',
        },
      ],
    })) as ApprovalRulePayload[];
    const rulesByScope = new Map<string, ApprovalRulePayload[]>();

    for (const rule of rules) {
      rulesByScope.set(rule.moduleScope, [...(rulesByScope.get(rule.moduleScope) ?? []), rule]);
    }

    for (const scope of scopes) {
      // An inactivated workflow turns approval off: only a module that never had a rule gets one from its approver setup.
      if (
        (!rulesByScope.has(scope) || rulesByScope.get(scope)!.length === 0) &&
        !(await db.approvalRule.findFirst({ where: { companyId, moduleScope: scope }, select: { id: true } }))
      ) {
        const defaultSetup = (await db.approverSetup.findFirst({
          where: {
            companyId,
            moduleScope: scope,
            status: 'Active',
          },
          include: {
            approvers: true,
          },
          orderBy: {
            createdAt: 'asc',
          },
        })) as (ApproverSetupWithUsers & { levelName: string }) | null;

        if (defaultSetup && defaultSetup.approvers.length > 0) {
          const moduleInfo = await db.module.findFirst({
            where: { code: scope },
            select: { name: true },
          });

          const createdRule = await db.approvalRule.create({
            data: {
              amount: '',
              amountRule: 'greaterThan',
              approverSetupId: defaultSetup.id,
              companyId,
              description: 'Default approval rule from approver setup',
              moduleName: moduleInfo?.name ?? scope,
              moduleScope: scope,
              routeName: defaultSetup.levelName || 'Default Route',
              ruleType: 'default',
              status: 'Active',
            },
            include: ApprovalRuleInclude,
          });

          rulesByScope.set(scope, [createdRule as ApprovalRulePayload]);
        }
      }
    }

    return rulesByScope;
  }

  private async findAccountsPayableVoucherAmounts(companyId: number, headers: JournalEntryHeaderPayload[]) {
    const apvIds = headers.filter((header) => header.referenceType === AccountsPayableVoucherReferenceType).map((header) => header.referenceId);

    if (!apvIds.length) {
      return new Map<string, Prisma.Decimal>();
    }

    const db = this.approvalDb(this.prisma);
    const vouchers = (await db.accountsPayableVoucher.findMany({
      where: {
        apvId: {
          in: apvIds,
        },
        companyId,
      },
      select: {
        amount: true,
        apvId: true,
      },
    })) as Array<{ amount: Prisma.Decimal; apvId: bigint }>;

    return new Map(vouchers.map((voucher) => [voucher.apvId.toString(), voucher.amount]));
  }

  private async findSourceTransactionReferenceNos(companyId: number, headers: JournalEntryHeaderPayload[]) {
    const db = this.approvalDb(this.prisma);
    const referenceNos = new Map<string, string>();
    const apvIds = headers.filter((header) => header.referenceType === AccountsPayableVoucherReferenceType).map((header) => header.referenceId);
    const cvIds = headers.filter((header) => header.referenceType === CashVoucherReferenceType).map((header) => header.referenceId);
    const dvIds = headers.filter((header) => header.referenceType === DisbursementVoucherReferenceType).map((header) => header.referenceId);
    const jvIds = headers.filter((header) => header.referenceType === JournalVoucherReferenceType).map((header) => header.referenceId);
    const billingIds = headers.filter((header) => header.referenceType === 'BILL').map((header) => header.referenceId);

    if (apvIds.length) {
      const vouchers = (await db.accountsPayableVoucher.findMany({
        where: {
          apvId: {
            in: apvIds,
          },
          companyId,
        },
        select: {
          apvId: true,
          transactionNo: true,
        },
      })) as Array<{ apvId: bigint; transactionNo: string }>;

      for (const voucher of vouchers) {
        referenceNos.set(getSourceReferenceKey(AccountsPayableVoucherReferenceType, voucher.apvId), voucher.transactionNo);
      }
    }

    if (cvIds.length) {
      const transactions = (
        (await db.cashVoucher.findMany({
          where: {
            companyId,
            id: {
              in: cvIds,
            },
          },
          select: {
            id: true,
            transactionNo: true,
          },
        })) as Array<{ id: bigint; transactionNo: string }>
      ).map(({ id, transactionNo }) => ({
        id,
        transactionNo,
      }));

      for (const transaction of transactions) {
        referenceNos.set(getSourceReferenceKey(CashVoucherReferenceType, transaction.id), transaction.transactionNo);
      }
    }

    if (dvIds.length) {
      const transactions = (
        (await db.disbursementVoucher.findMany({
          where: {
            companyId,
            id: {
              in: dvIds,
            },
          },
          select: {
            id: true,
            transactionNo: true,
          },
        })) as Array<{ id: bigint; transactionNo: string }>
      ).map(({ id, transactionNo }) => ({
        id,
        transactionNo,
      }));

      for (const transaction of transactions) {
        referenceNos.set(getSourceReferenceKey(DisbursementVoucherReferenceType, transaction.id), transaction.transactionNo);
      }
    }

    if (jvIds.length) {
      const vouchers = (await db.journalVoucher.findMany({
        where: {
          companyId,
          id: {
            in: jvIds,
          },
        },
        select: {
          id: true,
          transactionNo: true,
        },
      })) as Array<{ id: bigint; transactionNo: string }>;

      for (const voucher of vouchers) {
        referenceNos.set(getSourceReferenceKey(JournalVoucherReferenceType, voucher.id), voucher.transactionNo);
      }
    }

    if (billingIds.length) {
      const billings = (await db.billing.findMany({
        where: {
          companyId,
          id: { in: billingIds },
        },
        select: {
          id: true,
          transactionNo: true,
        },
      })) as Array<{ id: bigint; transactionNo: string }>;

      for (const billing of billings) {
        referenceNos.set(getSourceReferenceKey('BILL', billing.id), billing.transactionNo);
      }
    }

    return referenceNos;
  }

  private async buildApprovalContext(
    client: unknown,
    companyId: number,
    header: JournalEntryHeaderPayload,
    rulesByScope: Map<string, ApprovalRulePayload[]>,
    apvAmounts: Map<string, Prisma.Decimal>,
    sourceReferenceNos: Map<string, string>,
  ): Promise<ApprovalContext | null> {
    const amount = this.getApprovalAmount(header, apvAmounts);

    if (!amount) {
      return null;
    }

    const rule = findMatchingApprovalRule(rulesByScope.get(getApprovalModuleScope(header.referenceType)) ?? [], amount);
    const approvalPath = rule ? getRuleApprovalPath(rule) : [];

    if (!rule || !approvalPath.length) {
      return null;
    }

    const progress = await this.ensureApprovalProgress(client, companyId, header, rule, amount, approvalPath);

    return {
      amount,
      displayReferenceNo: getJournalEntryDisplayReferenceNo(header, sourceReferenceNos),
      header,
      progress,
      rule,
    };
  }

  private getApprovalAmount(header: JournalEntryHeaderPayload, apvAmounts: Map<string, Prisma.Decimal>) {
    if (header.referenceType !== AccountsPayableVoucherReferenceType) {
      return new Prisma.Decimal(header.totalDebit);
    }

    const amount = apvAmounts.get(header.referenceId.toString());

    return amount ? new Prisma.Decimal(amount) : null;
  }

  private async ensureApprovalProgress(
    client: unknown,
    companyId: number,
    header: JournalEntryHeaderPayload,
    rule: ApprovalRulePayload,
    amount: Prisma.Decimal,
    approvalPath: RuleApprovalPathEntry[],
  ) {
    const db = this.approvalDb(client);
    const referenceNo = getApprovalStateReferenceNo(header);
    // Copied so history stays readable after the rule is changed or deleted.
    const ruleDetails = { ruleId: rule.id, ruleName: rule.routeName, moduleName: rule.moduleName, isSequential: isSequentialApprovalRule(rule) };
    const existing = (await db.approvalTransaction.findFirst({
      where: {
        companyId,
        moduleScope: getApprovalModuleScope(header.referenceType),
        referenceNo,
      },
      include: ApprovalTransactionInclude,
    })) as ApprovalTransactionPayload | null;

    if (!existing) {
      return (await db.approvalTransaction.create({
        data: {
          amount,
          companyId,
          moduleScope: getApprovalModuleScope(header.referenceType),
          referenceNo,
          ...ruleDetails,
          status: ApprovalStatusForApproval,
          approvers: {
            create: approvalPath.map((approver) => ({
              sequence: approver.sequence,
              status: ApprovalStatusPending,
              userId: approver.userId,
            })),
          },
        },
        include: ApprovalTransactionInclude,
      })) as ApprovalTransactionPayload;
    }

    if (existing.status === ApprovalStatusDraft && !isSubmittedSourceStatus(header.sourceStatus ?? header.status)) {
      return existing;
    }

    const shouldReset =
      existing.ruleId !== rule.id ||
      existing.status === ApprovalStatusDraft ||
      isTerminalApprovalStatus(existing.status) ||
      !hasSameApprovalPath(existing.approvers, approvalPath);

    await db.approvalTransaction.update({
      where: {
        id: existing.id,
      },
      data: {
        amount,
        ...ruleDetails,
        status: shouldReset ? ApprovalStatusForApproval : existing.status,
      },
    });

    if (shouldReset) {
      await db.approvalTransactionApprover.deleteMany({
        where: {
          transactionId: existing.id,
        },
      });
      await db.approvalTransactionApprover.createMany({
        data: approvalPath.map((approver) => ({
          sequence: approver.sequence,
          status: ApprovalStatusPending,
          transactionId: existing.id,
          userId: approver.userId,
        })),
      });
    }

    const updated = await db.approvalTransaction.findFirst({
      where: {
        id: existing.id,
        companyId,
      },
      include: ApprovalTransactionInclude,
    });

    if (!updated) {
      throw new NotFoundException('Approval transaction not found.');
    }

    return updated as ApprovalTransactionPayload;
  }

  private async getApprovalContextForAction(user: AuthUser, companyId: number, transactionId: string) {
    const db = this.approvalDb(this.prisma);
    const directSource = parseDirectApprovalSourceId(transactionId);
    let header: JournalEntryHeaderPayload | null;

    if (directSource?.referenceType === PurchaseRequestReferenceType || directSource?.referenceType === PurchaseOrderReferenceType) {
      const source =
        directSource.referenceType === PurchaseRequestReferenceType
          ? await db.purchaseRequest.findFirst({
              where: { companyId, deletedAt: null, id: directSource.referenceId },
              select: {
                companyId: true,
                branchUnitId: true,
                createdAt: true,
                id: true,
                prDate: true,
                remarks: true,
                transNo: true,
                entries: { select: { qty: true, cost: true } },
              },
            })
          : await db.purchaseOrder.findFirst({
              where: { companyId, deletedAt: null, id: directSource.referenceId },
              select: {
                branchUnitId: true,
                companyId: true,
                createdAt: true,
                id: true,
                poDate: true,
                remarks: true,
                transNo: true,
                entries: { select: { netAmount: true } },
              },
            });

      if (source) {
        const isPurchaseRequest = directSource.referenceType === PurchaseRequestReferenceType;
        const purchaseSource = source as PurchaseRequestApprovalSource | PurchaseOrderApprovalSource;
        header = {
          branchUnitId: purchaseSource.branchUnitId,
          companyId: purchaseSource.companyId,
          createdAt: purchaseSource.createdAt,
          id: purchaseSource.id,
          isJournalEntryBacked: false,
          jeno: 0n,
          remarks: purchaseSource.remarks,
          referenceId: purchaseSource.id,
          referenceNo: purchaseSource.transNo,
          referenceType: directSource.referenceType,
          status: ApprovalStatusForApproval,
          totalDebit: isPurchaseRequest
            ? (purchaseSource as PurchaseRequestApprovalSource).entries.reduce(
                (sum, entry) => sum.plus(new Prisma.Decimal(entry.qty).times(entry.cost)),
                new Prisma.Decimal(0),
              )
            : (purchaseSource as PurchaseOrderApprovalSource).entries.reduce((sum, entry) => sum.plus(entry.netAmount), new Prisma.Decimal(0)),
          transactionDate: isPurchaseRequest
            ? (purchaseSource as PurchaseRequestApprovalSource).prDate
            : (purchaseSource as PurchaseOrderApprovalSource).poDate,
        };
      } else {
        header = null;
      }
    } else if (directSource?.referenceType === SalesQuotationReferenceType) {
      const quotation = (await db.salesQuotation.findFirst({
        where: { companyId, deletedAt: null, id: directSource.referenceId },
        select: {
          branchUnitId: true,
          companyId: true,
          createdAt: true,
          formValues: true,
          grossAmount: true,
          id: true,
          quotationDate: true,
          transactionNo: true,
        },
      })) as SalesQuotationApprovalSource | null;

      if (quotation) {
        const formValues = quotation.formValues as Record<string, unknown>;
        header = {
          branchUnitId: quotation.branchUnitId,
          companyId: quotation.companyId,
          createdAt: quotation.createdAt,
          id: quotation.id,
          isJournalEntryBacked: false,
          jeno: 0n,
          remarks: typeof formValues.remarks === 'string' ? formValues.remarks : null,
          referenceId: quotation.id,
          referenceNo: quotation.transactionNo,
          referenceType: SalesQuotationReferenceType,
          status: ApprovalStatusForApproval,
          totalDebit: quotation.grossAmount,
          transactionDate: quotation.quotationDate,
        };
      } else {
        header = null;
      }
    } else if (directSource?.referenceType === ServiceQuotationReferenceType) {
      const quotation = (await db.serviceQuotation.findFirst({
        where: { companyId, deletedAt: null, id: directSource.referenceId },
        select: {
          branchUnitId: true,
          companyId: true,
          createdAt: true,
          formValues: true,
          grossAmount: true,
          id: true,
          quotationDate: true,
          transactionNo: true,
        },
      })) as SalesQuotationApprovalSource | null;
      if (quotation) {
        const formValues = quotation.formValues as Record<string, unknown>;
        header = {
          branchUnitId: quotation.branchUnitId,
          companyId: quotation.companyId,
          createdAt: quotation.createdAt,
          id: quotation.id,
          isJournalEntryBacked: false,
          jeno: 0n,
          remarks: typeof formValues.remarks === 'string' ? formValues.remarks : null,
          referenceId: quotation.id,
          referenceNo: quotation.transactionNo,
          referenceType: ServiceQuotationReferenceType,
          status: ApprovalStatusForApproval,
          totalDebit: quotation.grossAmount,
          transactionDate: quotation.quotationDate,
        };
      } else {
        header = null;
      }
    } else if (directSource?.referenceType === ServiceInvoiceReferenceType) {
      const invoice = (await db.serviceInvoice.findFirst({
        where: { companyId, deletedAt: null, id: directSource.referenceId },
        select: ServiceInvoiceApprovalSourceSelect,
      })) as ServiceInvoiceApprovalSource | null;
      header = invoice ? mapServiceInvoiceApprovalHeader(invoice) : null;
    } else if (directSource?.referenceType === SalesOrderReferenceType) {
      const order = (await db.salesOrder.findFirst({
        where: { companyId, deletedAt: null, id: directSource.referenceId },
        select: {
          branchUnitId: true,
          companyId: true,
          createdAt: true,
          formValues: true,
          grossAmount: true,
          id: true,
          orderDate: true,
          transactionNo: true,
        },
      })) as SalesOrderApprovalSource | null;

      if (order) {
        const formValues = order.formValues as Record<string, unknown>;
        header = {
          branchUnitId: order.branchUnitId,
          companyId: order.companyId,
          createdAt: order.createdAt,
          id: order.id,
          isJournalEntryBacked: false,
          jeno: 0n,
          remarks: typeof formValues.remarks === 'string' ? formValues.remarks : null,
          referenceId: order.id,
          referenceNo: order.transactionNo,
          referenceType: SalesOrderReferenceType,
          status: ApprovalStatusForApproval,
          totalDebit: order.grossAmount,
          transactionDate: order.orderDate,
        };
      } else {
        header = null;
      }
    } else if (directSource?.referenceType === 'SALE') {
      const invoice = (await db.salesInvoice.findFirst({
        where: { companyId, deletedAt: null, id: directSource.referenceId },
        select: {
          branchUnitId: true,
          companyId: true,
          createdAt: true,
          grossAmount: true,
          id: true,
          invoiceDate: true,
          remarks: true,
          status: true,
          transactionNo: true,
        },
      })) as SalesInvoiceApprovalSource | null;

      if (invoice && !['Draft', 'Pending', 'For Approval', 'FOR_APPROVAL'].includes(invoice.status)) {
        throw new BadRequestException('This transaction is no longer pending approval.');
      }

      header = invoice
        ? {
            branchUnitId: invoice.branchUnitId,
            companyId: invoice.companyId,
            createdAt: invoice.createdAt,
            id: invoice.id,
            isJournalEntryBacked: false,
            jeno: 0n,
            remarks: invoice.remarks,
            referenceId: invoice.id,
            referenceNo: invoice.transactionNo,
            referenceType: 'SALE',
            status: ApprovalStatusForApproval,
            totalDebit: invoice.grossAmount,
            transactionDate: invoice.invoiceDate,
          }
        : null;
    } else if (directSource?.referenceType === 'DR') {
      const receipt = (await db.deliveryReceipt.findFirst({
        where: { companyId, deletedAt: null, id: directSource.referenceId },
        select: {
          branchUnitId: true,
          companyId: true,
          createdAt: true,
          documentDate: true,
          id: true,
          remarks: true,
          salesOrder: { select: { grossAmount: true } },
          salesOrderLinks: { select: { salesOrder: { select: { grossAmount: true } } } },
          status: true,
          transactionNo: true,
        },
      })) as DeliveryReceiptApprovalSource | null;

      if (receipt && !['Draft', 'For Approval'].includes(receipt.status)) {
        throw new BadRequestException('This transaction is no longer pending approval.');
      }

      header = receipt
        ? {
            branchUnitId: receipt.branchUnitId,
            companyId: receipt.companyId,
            createdAt: receipt.createdAt,
            id: receipt.id,
            isJournalEntryBacked: false,
            jeno: 0n,
            remarks: receipt.remarks,
            referenceId: receipt.id,
            referenceNo: receipt.transactionNo,
            referenceType: 'DR',
            status: ApprovalStatusForApproval,
            totalDebit: deliveryReceiptApprovalAmount(receipt),
            transactionDate: receipt.documentDate,
          }
        : null;
    } else if (directSource?.referenceType === DisbursementVoucherReferenceType) {
      const [source] = (await db.disbursementVoucher.findMany({
        where: { companyId, deletedAt: null, id: directSource.referenceId },
        select: {
          amount: true,
          branchUnitId: true,
          companyId: true,
          createdAt: true,
          documentDate: true,
          id: true,
          remarks: true,
          status: true,
          transactionNo: true,
        },
      })) as (DisbursementVoucherApprovalSource & { status: DisbursementVoucherStatus })[];
      header = source
        ? {
            branchUnitId: source.branchUnitId,
            companyId: source.companyId,
            createdAt: source.createdAt,
            id: source.id,
            isJournalEntryBacked: false,
            jeno: 0n,
            remarks: source.remarks,
            referenceId: source.id,
            referenceNo: source.transactionNo,
            referenceType: DisbursementVoucherReferenceType,
            status: source.status === DisbursementVoucherStatus.FOR_APPROVAL ? ApprovalStatusForApproval : source.status,
            totalDebit: source.amount,
            transactionDate: source.documentDate,
          }
        : null;
    } else if (directSource?.referenceType === PettyCashVoucherReferenceType) {
      const voucher = (await db.pettyCashVoucher.findMany({
        where: {
          companyId,
          deletedAt: null,
          id: directSource.referenceId,
        },
        select: {
          amount: true,
          companyId: true,
          createdAt: true,
          documentDate: true,
          id: true,
          remarks: true,
          status: true,
          transactionNo: true,
        },
      })) as PettyCashVoucherApprovalSource[];
      const [source] = voucher;

      header = source
        ? {
            branchUnitId: null,
            companyId: source.companyId,
            createdAt: source.createdAt,
            id: source.id,
            isJournalEntryBacked: false,
            jeno: 0n,
            remarks: source.remarks,
            referenceId: source.id,
            referenceNo: source.transactionNo,
            referenceType: PettyCashVoucherReferenceType,
            status: ApprovalStatusForApproval,
            totalDebit: source.amount,
            transactionDate: source.documentDate,
          }
        : null;
    } else if (directSource?.referenceType === PettyCashReplenishmentReferenceType) {
      const replenishment = (await db.pettyCashReplenishment.findMany({
        where: {
          companyId,
          deletedAt: null,
          id: directSource.referenceId,
        },
        select: {
          amount: true,
          companyId: true,
          createdAt: true,
          documentDate: true,
          id: true,
          remarks: true,
          status: true,
          transactionNo: true,
        },
      })) as PettyCashReplenishmentApprovalSource[];
      const [source] = replenishment;

      header = source
        ? {
            branchUnitId: null,
            companyId: source.companyId,
            createdAt: source.createdAt,
            id: source.id,
            isJournalEntryBacked: false,
            jeno: 0n,
            remarks: source.remarks,
            referenceId: source.id,
            referenceNo: source.transactionNo,
            referenceType: PettyCashReplenishmentReferenceType,
            status: ApprovalStatusForApproval,
            totalDebit: source.amount,
            transactionDate: source.documentDate,
          }
        : null;
    } else if (directSource?.referenceType === RevolvingFundReferenceType) {
      const fund = (await db.revolvingFund.findMany({
        where: {
          companyId,
          deletedAt: null,
          id: directSource.referenceId,
        },
        select: {
          amount: true,
          companyId: true,
          createdAt: true,
          documentDate: true,
          id: true,
          remarks: true,
          status: true,
          transactionNo: true,
        },
      })) as RevolvingFundApprovalSource[];
      const [source] = fund;

      header = source
        ? {
            branchUnitId: null,
            companyId: source.companyId,
            createdAt: source.createdAt,
            id: source.id,
            isJournalEntryBacked: false,
            jeno: 0n,
            remarks: source.remarks,
            referenceId: source.id,
            referenceNo: source.transactionNo,
            referenceType: RevolvingFundReferenceType,
            status: ApprovalStatusForApproval,
            totalDebit: source.amount,
            transactionDate: source.documentDate,
          }
        : null;
    } else if (directSource?.referenceType === FundLimitReferenceType) {
      const [source] = (await db.fundLimitRequest.findMany({
        where: { companyId, id: directSource.referenceId },
        select: FundLimitApprovalSelect,
      })) as FundLimitApprovalSource[];
      header = source ? mapFundLimitApprovalHeader(source) : null;
    } else if (directSource?.referenceType === PostDatedCheckReferenceType) {
      const [source] = (await db.postDatedCheckRegistry.findMany({
        where: { companyId, id: directSource.referenceId },
        select: PostDatedCheckApprovalSelect,
      })) as PostDatedCheckApprovalSource[];
      if (source) assertPostDatedCheckBranchAccess(user, companyId, source.branchUnitId);
      header = source ? mapPostDatedCheckApprovalHeader(source) : null;
    } else if (directSource?.referenceType === FundOpeningReferenceType) {
      const [source] = (await db.fundOpening.findMany({
        where: { companyId, id: directSource.referenceId },
        select: FundOpeningApprovalSelect,
      })) as FundOpeningApprovalSource[];
      header = source ? mapFundOpeningApprovalHeader(source) : null;
    } else if (directSource?.referenceType === PcfRfCountSheetReferenceType) {
      const [source] = (await db.pcfRfCountSheet.findMany({
        where: { companyId, deletedAt: null, id: directSource.referenceId },
        select: PcfRfCountSheetApprovalSelect,
      })) as PcfRfCountSheetApprovalSource[];
      header = source ? mapPcfRfCountSheetApprovalHeader(source) : null;
    } else if (directSource?.referenceType === RevolvingFundReplenishmentReferenceType) {
      const replenishment = (await db.revolvingFundReplenishment.findMany({
        where: {
          companyId,
          deletedAt: null,
          id: directSource.referenceId,
        },
        select: {
          amount: true,
          companyId: true,
          createdAt: true,
          documentDate: true,
          id: true,
          remarks: true,
          status: true,
          transactionNo: true,
        },
      })) as RevolvingFundReplenishmentApprovalSource[];
      const [source] = replenishment;

      header = source
        ? {
            branchUnitId: null,
            companyId: source.companyId,
            createdAt: source.createdAt,
            id: source.id,
            isJournalEntryBacked: false,
            jeno: 0n,
            remarks: source.remarks,
            referenceId: source.id,
            referenceNo: source.transactionNo,
            referenceType: RevolvingFundReplenishmentReferenceType,
            status: ApprovalStatusForApproval,
            totalDebit: source.amount,
            transactionDate: source.documentDate,
          }
        : null;
    } else if (directSource?.referenceType === RequestForPaymentReferenceType) {
      const requests = (await db.requestForPayment.findMany({
        where: {
          companyId,
          deletedAt: null,
          id: directSource.referenceId,
        },
        select: {
          amount: true,
          branchUnitId: true,
          companyId: true,
          createdAt: true,
          documentDate: true,
          id: true,
          remarks: true,
          status: true,
          transactionNo: true,
        },
      })) as RequestForPaymentApprovalSource[];
      const [source] = requests;

      header = source ? mapRequestForPaymentApprovalHeader(source) : null;
    } else if (directSource?.referenceType === AdvancesToSuppliersReferenceType) {
      const advance = (await db.advancesToSupplier.findMany({
        where: {
          companyId,
          deletedAt: null,
          id: directSource.referenceId,
        },
        select: {
          amount: true,
          companyId: true,
          createdAt: true,
          documentDate: true,
          id: true,
          remarks: true,
          status: true,
          transactionNo: true,
        },
      })) as AdvanceToSupplierApprovalSource[];
      const [source] = advance;

      header = source
        ? {
            branchUnitId: null,
            companyId: source.companyId,
            createdAt: source.createdAt,
            id: source.id,
            isJournalEntryBacked: false,
            jeno: 0n,
            remarks: source.remarks,
            referenceId: source.id,
            referenceNo: source.transactionNo,
            referenceType: AdvancesToSuppliersReferenceType,
            status: ApprovalStatusForApproval,
            totalDebit: source.amount,
            transactionDate: source.documentDate,
          }
        : null;
    } else if (directSource?.referenceType === CashAdvanceReferenceType) {
      const advance = (await db.cashAdvance.findMany({
        where: {
          companyId,
          deletedAt: null,
          id: directSource.referenceId,
        },
        select: {
          amount: true,
          branchUnitId: true,
          companyId: true,
          createdAt: true,
          documentDate: true,
          id: true,
          remarks: true,
          status: true,
          transactionNo: true,
        },
      })) as CashAdvanceApprovalSource[];
      let source: CashAdvanceApprovalSource | undefined = advance[0];
      if (!source) {
        const legacyDetail = await db.cashAdvanceDetail.findFirst({
          where: { companyId, id: directSource.referenceId, cashAdvance: { deletedAt: null } },
          select: {
            cashAdvance: {
              select: {
                amount: true,
                branchUnitId: true,
                companyId: true,
                createdAt: true,
                documentDate: true,
                id: true,
                remarks: true,
                status: true,
                transactionNo: true,
              },
            },
          },
        });
        source = legacyDetail?.cashAdvance as CashAdvanceApprovalSource | undefined;
      }

      if (source) {
        const batchNo = getBatchTransNo(source.transactionNo);
        const totalAmount = new Prisma.Decimal(source.amount);

        header = {
          branchUnitId: source.branchUnitId ?? null,
          companyId: source.companyId,
          createdAt: source.createdAt,
          id: source.id,
          isJournalEntryBacked: false,
          jeno: 0n,
          remarks: source.remarks,
          referenceId: source.id,
          referenceNo: batchNo,
          referenceType: CashAdvanceReferenceType,
          status: ApprovalStatusForApproval,
          totalDebit: totalAmount,
          transactionDate: source.documentDate,
        };
      } else {
        header = null;
      }
    } else {
      // Journal-entry backed approvals (e.g. JV) are addressed by header id, or by <module>:<document id>.
      header = (await db.journalEntryHeader.findFirst({
        where: directSource
          ? { companyId, referenceType: directSource.referenceType, referenceId: directSource.referenceId }
          : { companyId, id: parseJournalEntryHeaderId(transactionId) },
        select: JournalEntryHeaderSelect,
      })) as JournalEntryHeaderPayload | null;
    }

    if (!header) {
      throw new NotFoundException('Approval transaction not found.');
    }

    if (header.status !== ApprovalStatusForApproval && !(header.referenceType === 'BILL' && header.status === ApprovalStatusDraft)) {
      throw new BadRequestException('This transaction is no longer pending approval.');
    }

    if (!isSupportedApprovalSourceScope(header.referenceType)) {
      throw new BadRequestException(`Approval actions are not supported yet for ${header.referenceType}.`);
    }

    if (header.referenceType === 'BILL') {
      const billing = await db.billing.findFirst({
        where: {
          companyId,
          deletedAt: null,
          id: header.referenceId,
          status: { in: [BillingStatus.DRAFT, BillingStatus.FOR_APPROVAL] },
        },
        select: { id: true },
      });
      if (!billing) throw new NotFoundException('Billing record is no longer pending approval.');
    }

    const rulesByScope = await this.findActiveRulesByScope(companyId, [getApprovalModuleScope(header.referenceType)]);
    const apvAmounts = await this.findAccountsPayableVoucherAmounts(companyId, [header]);
    const sourceReferenceNos = await this.findSourceTransactionReferenceNos(companyId, [header]);
    const context = await this.buildApprovalContext(this.prisma, companyId, header, rulesByScope, apvAmounts, sourceReferenceNos);

    if (!context) {
      throw new BadRequestException('No active approval workflow applies to this transaction.');
    }

    return context;
  }

  /**
   * The approver path comes from the saved setup, so a role or override removed later must be caught here.
   * Company admins and super admins stay eligible; others need Approval Management and any permission of the transaction module.
   */
  private async assertApproverStillHasAccess(user: AuthUser, companyId: number, referenceType: string) {
    if (hasReservedRoleAccess(user, companyId)) return;

    const moduleScope = getApprovalModuleScope(referenceType);
    const module = await this.core.findFirstModule({
      where: { code: moduleScope },
      select: { permissions: { where: { isActive: true }, select: { code: true } } },
    });
    const grantedCodes = new Set(user.permissions.map((key) => key.slice(0, key.lastIndexOf(':'))));
    const hasApprovalManagement = grantedCodes.has(ApprovalManagementPermissionCode);
    // shortcut: a scope with no matching module (legacy data) is checked for Approval Management only; tighten once scopes are validated.
    const hasModule = !module || module.permissions.some((permission) => grantedCodes.has(permission.code));

    if (!hasApprovalManagement || !hasModule) {
      throw new ForbiddenException(
        `You no longer have access to approve ${moduleScope} transactions. Ask an administrator to update your role or the approver setup.`,
      );
    }
  }

  private assertUserCanAct({
    currentApprover,
    isSequential,
    selectedApprover,
  }: {
    action: 'approve' | 'disapprove' | 'return';
    currentApprover: ApprovalTransactionApproverPayload | undefined;
    isSequential: boolean;
    selectedApprover: ApprovalTransactionApproverPayload | undefined;
  }) {
    if (!currentApprover) {
      throw new BadRequestException('This transaction is already approved.');
    }

    if (!selectedApprover || selectedApprover.status !== ApprovalStatusPending) {
      throw new BadRequestException('You are not a pending approver for this transaction.');
    }

    if (isSequential && currentApprover.userId !== selectedApprover.userId) {
      throw new BadRequestException(`Waiting for ${currentApprover.user?.name ?? 'previous approver'} to approve first.`);
    }
  }

  private async syncApprovedSourceTransaction(client: unknown, header: JournalEntryHeaderPayload, userId: number, now: Date) {
    const db = this.approvalDb(client);
    let data: Record<string, unknown> = getApprovedSourceTransactionData(header.referenceType, userId, now);
    let approvedPurchaseOrderNumber: string | undefined;
    let temporaryPurchaseOrderNumber: string | undefined;

    if (
      [
        'PR',
        'PO',
        'APV',
        'DV',
        CashVoucherReferenceType,
        RequestForPaymentReferenceType,
        'PCV',
        'PCR',
        'BILL',
        'CR',
        'OR',
        'AR',
        'PVR',
        'JV',
        SalesQuotationReferenceType,
        ServiceQuotationReferenceType,
        SalesOrderReferenceType,
        'SALE',
        'DR',
        'BI',
      ].includes(header.referenceType)
    ) {
      const branchUnitId = header.branchUnitId ?? (await findApprovalSourceBranchUnitId(db, header));
      if (!branchUnitId) {
        throw new BadRequestException(`Cannot assign an official ${header.referenceType} number without a branch.`);
      }

      const sourceJournalVoucher =
        header.referenceType === 'JV'
          ? await db.journalVoucher.findFirst({
              where: { companyId: header.companyId, id: header.referenceId },
              select: { temporaryId: true, transactionNo: true },
            })
          : null;
      const sourceReceipt =
        header.referenceType === 'CR'
          ? await db.collectionReceipt.findFirst({
              where: { companyId: header.companyId, id: header.referenceId },
              select: { receiptNo: true, temporaryId: true, transactionNo: true },
            })
          : header.referenceType === 'OR'
            ? await db.officialReceipt.findFirst({
                where: { companyId: header.companyId, id: header.referenceId },
                select: { receiptNo: true, temporaryId: true, transactionNo: true },
              })
            : header.referenceType === 'AR'
              ? await db.acknowledgementReceipt.findFirst({
                  where: { companyId: header.companyId, id: header.referenceId },
                  select: { receiptNo: true, temporaryId: true, transactionNo: true },
                })
              : header.referenceType === 'PVR'
                ? await db.provisionalReceipt.findFirst({
                    where: { companyId: header.companyId, id: header.referenceId },
                    select: { receiptNo: true, temporaryId: true, transactionNo: true },
                  })
                : null;
      const sourceSalesTransaction =
        header.referenceType === SalesQuotationReferenceType
          ? await db.salesQuotation.findFirst({
              where: { companyId: header.companyId, id: header.referenceId },
              select: { temporaryId: true, transactionNo: true },
            })
          : header.referenceType === ServiceQuotationReferenceType
            ? await db.serviceQuotation.findFirst({
                where: { companyId: header.companyId, id: header.referenceId },
                select: { temporaryId: true, transactionNo: true },
              })
            : header.referenceType === SalesOrderReferenceType
              ? await db.salesOrder.findFirst({
                  where: { companyId: header.companyId, id: header.referenceId },
                  select: { temporaryId: true, transactionNo: true },
                })
              : header.referenceType === 'DR'
                ? await db.deliveryReceipt.findFirst({
                    where: { companyId: header.companyId, id: header.referenceId },
                    select: { salesOrderId: true, temporaryId: true, transactionNo: true },
                  })
                : header.referenceType === 'SALE'
                  ? await db.salesInvoice.findFirst({ where: { companyId: header.companyId, id: header.referenceId }, select: { transactionNo: true } })
                  : header.referenceType === 'BI'
                    ? await db.billingInvoice.findFirst({ where: { companyId: header.companyId, id: header.referenceId }, select: { transactionNo: true } })
                    : null;
      // A PR/PO re-approved after an edit keeps its official number; only a temporary number is replaced.
      const sourcePurchaseTransaction =
        header.referenceType === 'PR'
          ? await db.purchaseRequest.findFirst({ where: { companyId: header.companyId, id: header.referenceId }, select: { temporaryId: true, transNo: true } })
          : header.referenceType === 'PO'
            ? await db.purchaseOrder.findFirst({ where: { companyId: header.companyId, id: header.referenceId }, select: { temporaryId: true, transNo: true } })
            : null;
      const existingPurchaseOfficialNumber = getExistingOfficialPurchaseNumber(sourcePurchaseTransaction);
      // DV/CV/RFP/PCV/PCR keep an already issued number; an unissued one keeps a MANUAL number typed on the draft.
      const sourceFundVoucher =
        header.referenceType === 'DV'
          ? await db.disbursementVoucher.findFirst({
              where: { companyId: header.companyId, id: header.referenceId },
              select: { temporaryTransactionNo: true, transactionNo: true },
            })
          : header.referenceType === 'PCV'
            ? await db.pettyCashVoucher.findFirst({
                where: { companyId: header.companyId, id: header.referenceId },
                select: { temporaryTransactionNo: true, transactionNo: true },
              })
            : header.referenceType === 'PCR'
              ? await db.pettyCashReplenishment.findFirst({
                  where: { companyId: header.companyId, id: header.referenceId },
                  select: { temporaryTransactionNo: true, transactionNo: true },
                })
              : header.referenceType === CashVoucherReferenceType
                ? await db.cashVoucher.findFirst({
                    where: { companyId: header.companyId, id: header.referenceId },
                    select: { temporaryTransactionNo: true, transactionNo: true },
                  })
                : header.referenceType === RequestForPaymentReferenceType
                  ? await db.requestForPayment.findFirst({
                      where: { companyId: header.companyId, id: header.referenceId },
                      select: { temporaryTransactionNo: true, transactionNo: true },
                    })
                  : null;
      const fundVoucherNumber = typeof sourceFundVoucher?.transactionNo === 'string' ? sourceFundVoucher.transactionNo : undefined;
      const fundVoucherTemporaryNumber = typeof sourceFundVoucher?.temporaryTransactionNo === 'string' ? sourceFundVoucher.temporaryTransactionNo : undefined;
      const existingFundVoucherNumber = fundVoucherNumber && !fundVoucherTemporaryNumber && !fundVoucherNumber.includes('TMP-') ? fundVoucherNumber : undefined;
      let linkedDeliveryReceiptNumber: string | undefined;
      if (
        header.referenceType === 'DR' &&
        sourceSalesTransaction &&
        'salesOrderId' in sourceSalesTransaction &&
        sourceSalesTransaction.salesOrderId &&
        typeof sourceSalesTransaction.transactionNo === 'string' &&
        (sourceSalesTransaction.transactionNo === sourceSalesTransaction.temporaryId || sourceSalesTransaction.transactionNo.includes('TMP-'))
      ) {
        const salesOrder = await db.salesOrder.findFirst({
          where: { companyId: header.companyId, id: sourceSalesTransaction.salesOrderId },
          select: { transactionNo: true },
        });
        if (typeof salesOrder?.transactionNo !== 'string' || salesOrder.transactionNo.includes('TMP-')) {
          throw new BadRequestException('Approve the linked Sales Order before assigning a Delivery Receipt number.');
        }
        const runningNumber = Number(salesOrder.transactionNo.match(/(\d+)(?!.*\d)/)?.[1]);
        if (!Number.isSafeInteger(runningNumber) || runningNumber <= 0) {
          throw new BadRequestException('The linked Sales Order number has no valid numeric sequence.');
        }
        const sequence = await resolveTransactionNumberSequenceForCompanyBranch(
          client as Prisma.TransactionClient,
          { branchUnitId, companyId: header.companyId, moduleCode: 'DR', createDefaultIfMissing: true },
          this.core ? this.core.numberingReferences() : undefined,
        );
        linkedDeliveryReceiptNumber = formatTransactionNumber(sequence, runningNumber);
        const numberOwner = await db.deliveryReceipt.findFirst({
          where: { companyId: header.companyId, branchUnitId, transactionNo: linkedDeliveryReceiptNumber, deletedAt: null },
          select: { id: true },
        });
        if (numberOwner && numberOwner.id !== header.referenceId) {
          // A later receipt for the same order needs its own DR sequence number.
          linkedDeliveryReceiptNumber = undefined;
        }
      }
      const officialNumber =
        existingPurchaseOfficialNumber ??
        existingFundVoucherNumber ??
        (typeof sourceJournalVoucher?.transactionNo === 'string' && sourceJournalVoucher.transactionNo !== sourceJournalVoucher.temporaryId
          ? sourceJournalVoucher.transactionNo
          : typeof sourceReceipt?.transactionNo === 'string' && sourceReceipt.transactionNo !== sourceReceipt.temporaryId
            ? sourceReceipt.transactionNo
            : typeof sourceSalesTransaction?.transactionNo === 'string' &&
                // SI and BI have no temporaryId column: a TMP- number is still temporary.
                (['SALE', 'BI'].includes(header.referenceType)
                  ? !sourceSalesTransaction.transactionNo.includes('TMP-')
                  : 'temporaryId' in sourceSalesTransaction && sourceSalesTransaction.transactionNo !== sourceSalesTransaction.temporaryId)
              ? sourceSalesTransaction.transactionNo
              : (linkedDeliveryReceiptNumber ??
                (await resolveTransactionNumberForCompanyBranch(
                  client as Prisma.TransactionClient,
                  {
                    branchUnitId,
                    companyId: header.companyId,
                    moduleCode: header.referenceType === 'BILL' ? 'B' : header.referenceType === 'SALE' ? 'SI' : header.referenceType,
                    requestedTransactionNumber: pickRequestedTransactionNumber(fundVoucherTemporaryNumber, fundVoucherNumber),
                    // The MANUAL number typed on the draft already belongs to this record.
                    isIssued: async (transactionNumber, context) =>
                      transactionNumber !== fundVoucherNumber &&
                      (await isApprovalSourceNumberIssued(db, header.referenceType, header.companyId, branchUnitId, transactionNumber, context.scope)),
                  },
                  this.core ? this.core.numberingReferences() : undefined,
                ))));
      // SI / DR number order = date order: no official number for a date before the last numbered document.
      // A document that already holds its official number (re-approval after edit) is not checked again.
      const issuesSalesNumber =
        typeof sourceSalesTransaction?.transactionNo === 'string' &&
        (header.referenceType === 'SALE'
          ? sourceSalesTransaction.transactionNo.includes('TMP-')
          : header.referenceType === 'DR' &&
            !isOfficialNumber({
              transactionNo: sourceSalesTransaction.transactionNo,
              temporaryId: 'temporaryId' in sourceSalesTransaction ? (sourceSalesTransaction.temporaryId as string | null) : null,
            }));
      if (issuesSalesNumber && header.referenceType === 'SALE') {
        const invoice = await db.salesInvoice.findFirst({ where: { companyId: header.companyId, id: header.referenceId }, select: { invoiceDate: true } });
        if (invoice) {
          await assertNotBackdated(client as Prisma.TransactionClient, {
            kind: 'SI',
            companyId: header.companyId,
            branchUnitId,
            recordId: header.referenceId,
            documentDate: invoice.invoiceDate as Date,
          });
        }
      }
      if (issuesSalesNumber && header.referenceType === 'DR') {
        const receipt = await db.deliveryReceipt.findFirst({ where: { companyId: header.companyId, id: header.referenceId }, select: { documentDate: true } });
        if (receipt) {
          await assertNotBackdated(client as Prisma.TransactionClient, {
            kind: 'DR',
            companyId: header.companyId,
            branchUnitId,
            recordId: header.referenceId,
            documentDate: receipt.documentDate as Date,
          });
        }
      }
      const sourcePurchaseOrder =
        header.referenceType === 'PO'
          ? await db.purchaseOrder.findFirst({
              where: { companyId: header.companyId, id: header.referenceId },
              select: { temporaryId: true },
            })
          : null;
      const sourceBilling =
        header.referenceType === 'BILL'
          ? await db.billing.findFirst({
              where: { companyId: header.companyId, id: header.referenceId },
              select: { invoiceNo: true, transactionNo: true },
            })
          : null;
      if (header.referenceType === 'PO') {
        approvedPurchaseOrderNumber = officialNumber;
        temporaryPurchaseOrderNumber = typeof sourcePurchaseOrder?.temporaryId === 'string' ? sourcePurchaseOrder.temporaryId : undefined;
      }
      data = {
        ...data,
        ...(header.referenceType === 'BILL'
          ? {
              transactionNo: officialNumber,
              ...(sourceBilling?.invoiceNo === sourceBilling?.transactionNo ? { invoiceNo: null } : {}),
            }
          : ['CR', 'OR', 'AR', 'PVR'].includes(header.referenceType)
            ? {
                transactionNo: officialNumber,
                ...(sourceReceipt?.receiptNo === sourceReceipt?.transactionNo ? { receiptNo: officialNumber } : {}),
              }
            : [
                  SalesQuotationReferenceType,
                  ServiceQuotationReferenceType,
                  SalesOrderReferenceType,
                  'DV',
                  CashVoucherReferenceType,
                  RequestForPaymentReferenceType,
                  'APV',
                  'PCV',
                  'PCR',
                  'JV',
                  'SALE',
                  'DR',
                  'BI',
                ].includes(header.referenceType)
              ? { transactionNo: officialNumber }
              : { transNo: officialNumber }),
        ...(['DV', CashVoucherReferenceType, RequestForPaymentReferenceType, 'PCV', 'PCR'].includes(header.referenceType)
          ? { temporaryTransactionNo: null }
          : {}),
        ...(['APV', 'DR'].includes(header.referenceType) ? { temporaryId: null } : {}),
      };
    }

    if (header.referenceType === PostDatedCheckReferenceType) {
      const registryNo = await issuePostDatedCheckNumber(
        client as Prisma.TransactionClient,
        header.companyId,
        header.referenceId,
        this.core.numberingReferences(),
      );
      data = { ...data, registryNo };
    }

    if (header.referenceType === 'DR') {
      // Accounting-Only DR: delivery quantity controls only, no warehouse/stock check this release.
      await assertReceiptReadyForPosting(client as Prisma.TransactionClient, header.companyId, header.referenceId);
      await assertFirstOrderForReceipt(client as Prisma.TransactionClient, header.companyId, header.referenceId);
    }
    if (header.referenceType === 'SALE') {
      // Approval posts the invoice: the accounting entries must be balanced with account codes.
      const invoiceForPosting = await db.salesInvoice.findFirst({
        where: { companyId: header.companyId, id: header.referenceId },
        select: { formValues: true },
      });
      assertSalesInvoiceEntriesBalanced(invoiceForPosting?.formValues);
      await assertSalesInvoiceReceiptBalance(client as Prisma.TransactionClient, header.companyId, header.referenceId);
      await assertFirstReceiptForInvoice(client as Prisma.TransactionClient, header.companyId, header.referenceId);
    }
    if (header.referenceType === 'CR') {
      await assertCollectionReceiptInvoiceBalance(client as Prisma.TransactionClient, header.companyId, header.referenceId);
      await assertFirstInvoiceForCollection(client as Prisma.TransactionClient, header.companyId, header.referenceId);
    }
    if (header.referenceType === SalesOrderReferenceType) {
      await assertFirstQuotationForOrder(client as Prisma.TransactionClient, header.companyId, header.referenceId);
    }
    if (header.referenceType === ServiceInvoiceReferenceType) {
      // Approval posts the invoice, so its journal must exist and balance.
      const journal = (await db.journalEntryHeader.findFirst({
        where: { companyId: header.companyId, referenceType: ServiceInvoiceJournalReferenceType, referenceId: header.referenceId },
        select: { totalCredit: true, totalDebit: true },
      })) as { totalCredit: Prisma.Decimal; totalDebit: Prisma.Decimal } | null;
      if (!journal || !new Prisma.Decimal(journal.totalDebit).equals(new Prisma.Decimal(journal.totalCredit))) {
        throw new BadRequestException('Service invoice accounting entries must be balanced before it can be approved.');
      }
    }
    const result = await updateSourceTransaction(db, header, data);

    // An approved PR pushes lines added since the last approval into its linked Draft / For Approval POs.
    if (header.referenceType === 'PR' && this.purchaseOrders) {
      await this.purchaseOrders.appendNewPurchaseRequestLines(client as Prisma.TransactionClient, header.companyId, header.referenceId, userId);
    }

    if (temporaryPurchaseOrderNumber && approvedPurchaseOrderNumber) {
      await this.replaceTemporaryPurchaseOrderReferences(db, header.companyId, temporaryPurchaseOrderNumber, approvedPurchaseOrderNumber);
    }

    if (result.count === 0) {
      throw new NotFoundException('Source transaction not found.');
    }

    const journalHeaderId =
      header.isJournalEntryBacked !== false
        ? header.id
        : header.referenceType === DisbursementVoucherReferenceType || header.referenceType === ServiceInvoiceReferenceType
          ? (
              await db.journalEntryHeader.findFirst({
                where: { companyId: header.companyId, referenceType: getSourceJournalReferenceType(header.referenceType), referenceId: header.referenceId },
                select: { id: true },
              })
            )?.id
          : null;
    if (journalHeaderId) {
      await db.journalEntryHeader.update({
        where: {
          id: journalHeaderId,
        },
        data: {
          status: JournalEntryStatusPosted,
          ...(['JV', 'CR', 'OR', 'AR', 'PVR', 'BI'].includes(header.referenceType) && typeof data.transactionNo === 'string'
            ? { referenceNo: data.transactionNo }
            : {}),
        },
      });
    }
  }

  private async syncDisapprovedSourceTransaction(client: unknown, header: JournalEntryHeaderPayload, userId: number, now: Date) {
    const db = this.approvalDb(client);
    const data = getDisapprovedSourceTransactionData(header.referenceType, userId, now);
    const result = await updateSourceTransaction(db, header, data);

    if (result.count === 0) {
      throw new NotFoundException('Source transaction not found.');
    }
    if (header.referenceType === 'BD') {
      await (client as Prisma.TransactionClient).bankDepositItem.updateMany({
        where: { bankDepositId: header.referenceId, companyId: header.companyId, releasedAt: null },
        data: { releasedAt: now },
      });
    }
    if (header.referenceType === PostDatedCheckReferenceType)
      await freePostDatedCheckReservations(client as Prisma.TransactionClient, header.companyId, header.referenceId);

    const journalHeaderId =
      header.isJournalEntryBacked !== false
        ? header.id
        : header.referenceType === DisbursementVoucherReferenceType || header.referenceType === ServiceInvoiceReferenceType
          ? (
              await db.journalEntryHeader.findFirst({
                where: { companyId: header.companyId, referenceType: getSourceJournalReferenceType(header.referenceType), referenceId: header.referenceId },
                select: { id: true },
              })
            )?.id
          : null;
    if (journalHeaderId) {
      await db.journalEntryHeader.update({
        where: {
          id: journalHeaderId,
        },
        data: {
          status: ApprovalStatusDisapproved,
        },
      });
    }
  }

  private async syncReturnedSourceTransaction(client: unknown, header: JournalEntryHeaderPayload, userId: number, now: Date) {
    const db = this.approvalDb(client);
    const result = await updateSourceTransaction(db, header, getReturnedSourceTransactionData(header.referenceType, userId, now));
    if (result.count === 0) throw new NotFoundException('Source transaction not found.');

    const journalHeaderId =
      header.isJournalEntryBacked !== false
        ? header.id
        : header.referenceType === DisbursementVoucherReferenceType || header.referenceType === ServiceInvoiceReferenceType
          ? (
              await db.journalEntryHeader.findFirst({
                where: { companyId: header.companyId, referenceType: getSourceJournalReferenceType(header.referenceType), referenceId: header.referenceId },
                select: { id: true },
              })
            )?.id
          : null;
    if (journalHeaderId) {
      await db.journalEntryHeader.update({
        where: { id: journalHeaderId },
        data: { status: header.referenceType === 'BILL' ? ApprovalStatusReturnedForRevision : ApprovalStatusDraft },
      });
    }
  }

  private async replaceTemporaryPurchaseOrderReferences(
    db: ApprovalManagementPrismaClient,
    companyId: number,
    temporaryNumber: string,
    officialNumber: string,
  ) {
    const vouchers = (await db.accountsPayableVoucher.findMany({
      where: { companyId, referenceNo: { contains: temporaryNumber } },
      select: { apvId: true, referenceNo: true },
    })) as Array<{ apvId: bigint; referenceNo: string | null }>;

    for (const voucher of vouchers) {
      const references = String(voucher.referenceNo ?? '').split(/([;,])/g);
      let changed = false;
      const nextReferenceNo = references
        .map((reference) => {
          if (reference.trim().toLowerCase() !== temporaryNumber.trim().toLowerCase()) return reference;
          changed = true;
          return reference.replace(reference.trim(), officialNumber);
        })
        .join('');

      if (changed) {
        await db.accountsPayableVoucher.update({
          where: { apvId: voucher.apvId },
          data: { referenceNo: nextReferenceNo },
        });
      }
    }
  }

  private async mapUpdatedApprovalTransaction(context: ApprovalContext, currentUserId: number) {
    const db = this.approvalDb(this.prisma);
    const updated = (await db.approvalTransaction.findFirst({
      where: {
        id: context.progress.id,
        companyId: context.header.companyId,
      },
      include: ApprovalTransactionInclude,
    })) as ApprovalTransactionPayload | null;

    if (!updated) {
      throw new NotFoundException('Approval transaction not found.');
    }

    const missingUserIds = [...new Set(updated.approvers.filter((a) => !a.user?.name).map((a) => a.userId))];
    const userMap = missingUserIds.length > 0 && this.core ? await this.core.auditUserNames(missingUserIds) : new Map<number, string>();

    return mapApprovalContext(
      {
        amount: new Prisma.Decimal(updated.amount),
        displayReferenceNo: context.displayReferenceNo,
        header: context.header,
        progress: updated,
        rule: context.rule,
      },
      currentUserId,
      userMap,
    );
  }

  private approvalDb(client: unknown) {
    if (client && typeof client === 'object' && 'persistence' in client) {
      return (client as { persistence: ApprovalManagementPrismaClient }).persistence;
    }
    return client as ApprovalManagementPrismaClient;
  }
}

const AccountsPayableVoucherReferenceType = 'APV';
const CashVoucherReferenceType = 'CV';
const DisbursementVoucherReferenceType = 'DV';
const PurchaseRequestReferenceType = 'PR';
const PurchaseOrderReferenceType = 'PO';
const SalesQuotationReferenceType = 'SQ';
const ServiceQuotationReferenceType = 'SQS';
// Service Invoice approvals use their own scope; its journal rows keep referenceType 'SI'.
const ServiceInvoiceReferenceType = 'SVI';
const ServiceInvoiceJournalReferenceType = 'SI';
const ServiceInvoiceApprovalSourceSelect = {
  branchUnitId: true,
  companyId: true,
  createdAt: true,
  documentDate: true,
  grossAmount: true,
  id: true,
  remarks: true,
  transactionNo: true,
} as const;
type ServiceInvoiceApprovalSource = {
  branchUnitId: number;
  companyId: number;
  createdAt: Date;
  documentDate: Date;
  grossAmount: Prisma.Decimal;
  id: bigint;
  remarks: string | null;
  transactionNo: string;
};

/** Journal header referenceType for a non-journal-backed source (SVI journals are stored as 'SI'). */
function getSourceJournalReferenceType(referenceType: string) {
  return referenceType === ServiceInvoiceReferenceType ? ServiceInvoiceJournalReferenceType : referenceType;
}

function mapServiceInvoiceApprovalHeader(invoice: ServiceInvoiceApprovalSource) {
  return {
    branchUnitId: invoice.branchUnitId,
    companyId: invoice.companyId,
    createdAt: invoice.createdAt,
    id: invoice.id,
    isJournalEntryBacked: false,
    jeno: 0n,
    remarks: invoice.remarks,
    referenceId: invoice.id,
    referenceNo: invoice.transactionNo,
    referenceType: ServiceInvoiceReferenceType,
    status: ApprovalStatusForApproval,
    totalDebit: invoice.grossAmount,
    transactionDate: invoice.documentDate,
  } satisfies JournalEntryHeaderPayload;
}
const SalesOrderReferenceType = 'SO';
const JournalVoucherReferenceType = 'JV';
const PettyCashVoucherReferenceType = 'PCV';
const PettyCashReplenishmentReferenceType = 'PCR';
const RevolvingFundReferenceType = 'RF';
const RevolvingFundReplenishmentReferenceType = 'RFR';
const RequestForPaymentReferenceType = 'RFP';
const PcfRfCountSheetReferenceType = 'PRCS';
const FundOpeningReferenceType = 'FOPN';
const FundLimitReferenceType = 'FLMT';
const PostDatedCheckReferenceType = 'PDCW';
const AdvancesToSuppliersReferenceType = 'ATS';
const AcknowledgementReceiptReferenceType = 'AR';
const OfficialReceiptReferenceType = 'OR';
const CollectionReceiptReferenceType = 'CR';
const CashAdvanceReferenceType = 'CA';
const JournalEntryStatusPosted = 'Posted';
const ApprovalStatusApproved = 'Approved';
const ApprovalStatusDisapproved = 'Disapproved';
const ApprovalStatusReturnedForRevision = 'Returned for Revision';
const ApprovalStatusForApproval = 'For Approval';
const ApprovalStatusDraft = 'Draft';

function isSubmittedSourceStatus(status: string | undefined) {
  const normalized = status?.trim().toUpperCase();
  return normalized === 'FOR_APPROVAL' || normalized === 'FOR APPROVAL';
}
const ApprovalStatusPending = 'Pending';
const ApprovalActionRemarksMaxLength = 500;

function getApprovalAuditTarget(referenceType: string): { entityType: string; module: string } | null {
  switch (referenceType) {
    case AcknowledgementReceiptReferenceType:
      return { entityType: 'Acknowledgement Receipt', module: 'Acknowledgement Receipt' };
    case OfficialReceiptReferenceType:
      return { entityType: 'Official Receipt', module: 'Official Receipt' };
    case CollectionReceiptReferenceType:
      return { entityType: 'Collection Receipt', module: 'Collection Receipt' };
    case 'BD':
      return { entityType: 'Bank Deposit', module: 'Bank Deposit' };
    case PostDatedCheckReferenceType:
      return { entityType: 'Post Dated Check', module: 'Post Dated Check' };
    case 'PVR':
      return { entityType: 'Provisional Receipt', module: 'Provisional Receipt' };
    case PurchaseRequestReferenceType:
      return { entityType: 'PurchaseRequest', module: 'Purchase Request' };
    case PurchaseOrderReferenceType:
      return { entityType: 'PurchaseOrder', module: 'Purchase Order' };
    case AccountsPayableVoucherReferenceType:
      return { entityType: 'AccountsPayableVoucher', module: 'Accounts Payable Voucher' };
    case DisbursementVoucherReferenceType:
      return { entityType: 'DisbursementVoucher', module: 'Disbursement Voucher' };
    case AdvancesToSuppliersReferenceType:
      return { entityType: 'AdvancesToSupplier', module: 'Advances to Supplier' };
    case CashAdvanceReferenceType:
      return { entityType: 'CashAdvance', module: 'Cash Advance' };
    case CashVoucherReferenceType:
      return { entityType: 'CashVoucher', module: 'Cash Voucher' };
    case PettyCashVoucherReferenceType:
      return { entityType: 'PettyCashVoucher', module: 'Petty Cash Voucher' };
    case PettyCashReplenishmentReferenceType:
      return { entityType: 'PettyCashReplenishment', module: 'Petty Cash Replenishment' };
    case RevolvingFundReferenceType:
      return { entityType: 'RevolvingFund', module: 'Revolving Fund' };
    case RevolvingFundReplenishmentReferenceType:
      return { entityType: 'RevolvingFundReplenishment', module: 'Revolving Fund Replenishment' };
    case PcfRfCountSheetReferenceType:
      return { entityType: 'PcfRfCountSheet', module: 'PCF/RF Count Sheet' };
    case FundOpeningReferenceType:
      return { entityType: 'FundOpening', module: 'Fund Opening' };
    case FundLimitReferenceType:
      return { entityType: 'FundLimitRequest', module: 'Authorized Fund Amount' };
    case RequestForPaymentReferenceType:
      return { entityType: 'RequestForPayment', module: 'Request for Payment' };
    case JournalVoucherReferenceType:
      return { entityType: 'JournalVoucher', module: 'Journal Voucher' };
    case 'DR':
      return { entityType: 'DeliveryReceipt', module: 'Delivery Receipt' };
    default: {
      const salesTarget = getSalesApprovalAuditTarget(referenceType);
      if (salesTarget) {
        return { entityType: salesTarget.entityType, module: salesTarget.label };
      }
      return null;
    }
  }
}

function getApprovalAuditReferenceType(moduleScope: string) {
  const referenceType = moduleScope === 'B' ? 'BILL' : moduleScope === 'SI' ? 'SALE' : moduleScope;
  return isSupportedApprovalSourceScope(referenceType) ? referenceType : null;
}

function formatAuditActionLabel(action: string) {
  const labels: Record<string, string> = {
    APPROVE: 'Approved',
    APPROVED: 'Approved',
    CREATE: 'Created',
    DELETE: 'Deleted',
    DISAPPROVED: 'Rejected',
    REJECT: 'Rejected',
    RETURNED_FOR_REVISION: 'Returned for Revision',
    RETURN_FOR_REVISION: 'Returned for Revision',
    UPDATE: 'Updated',
    VIEW: 'Viewed',
  };
  const normalized = action.trim().toUpperCase();
  return (
    labels[normalized] ??
    normalized
      .replace(/[_\s]+/g, ' ')
      .toLowerCase()
      .replace(/\b\w/g, (letter) => letter.toUpperCase())
  );
}

function getSalesApprovalAuditTarget(referenceType: string) {
  switch (referenceType) {
    case 'BI':
      return { entityType: 'BillingInvoice', label: 'Billing Invoice' };
    case 'BILL':
      return { entityType: 'Billing', label: 'Billing' };
    case 'BS':
      return { entityType: 'BillingStatement', label: 'Billing Statement' };
    case 'SALE':
      return { entityType: 'SalesInvoice', label: 'Sales Invoice' };
    case 'SQ':
      return { entityType: 'SalesQuotation', label: 'Sales Quotation' };
    case 'SQS':
      return { entityType: 'ServiceQuotation', label: 'Service Quotation' };
    case 'SVI':
      return { entityType: 'ServiceInvoice', label: 'Service Invoice' };
    case 'SO':
      return { entityType: 'SalesOrder', label: 'Sales Order' };
    default:
      return null;
  }
}

const SupportedApprovalSourceScopes = [
  'APV',
  'CV',
  'DV',
  'PR',
  'PO',
  'SQ',
  'SQS',
  'SVI',
  'SO',
  'DR',
  'JV',
  'PCV',
  'PCR',
  'RF',
  'RFR',
  'RFP',
  'PRCS',
  'FOPN',
  'FLMT',
  'ATS',
  'CA',
  'SALE',
  'OR',
  'CR',
  'BD',
  'PDCW',
  'AR',
  'PVR',
  'BI',
  'BILL',
  'BS',
] as const;
const JournalBackedApprovalSourceScopes = SupportedApprovalSourceScopes.filter(
  (scope) =>
    scope !== DisbursementVoucherReferenceType &&
    scope !== PettyCashVoucherReferenceType &&
    scope !== PettyCashReplenishmentReferenceType &&
    scope !== RevolvingFundReferenceType &&
    scope !== RevolvingFundReplenishmentReferenceType &&
    scope !== RequestForPaymentReferenceType &&
    scope !== PcfRfCountSheetReferenceType &&
    scope !== FundOpeningReferenceType &&
    scope !== FundLimitReferenceType &&
    scope !== PostDatedCheckReferenceType &&
    scope !== AdvancesToSuppliersReferenceType &&
    scope !== CashAdvanceReferenceType &&
    scope !== SalesOrderReferenceType &&
    scope !== ServiceInvoiceReferenceType &&
    scope !== 'DR',
);
type SupportedApprovalSourceScope = (typeof SupportedApprovalSourceScopes)[number];

function isSupportedApprovalSourceScope(referenceType: string): referenceType is SupportedApprovalSourceScope {
  return (SupportedApprovalSourceScopes as readonly string[]).includes(referenceType);
}

/** The Approval Management module and its primary permission share this code. */
const ApprovalManagementPermissionCode = 'AM';
const TransactionModuleTypeWhere = [
  { type: { array_contains: ['transaction'] } },
  { type: { array_contains: ['Transaction'] } },
] satisfies CorePrisma.ModuleWhereInput[];

const JournalEntryHeaderSelect = {
  branchUnitId: true,
  companyId: true,
  createdAt: true,
  id: true,
  jeno: true,
  remarks: true,
  referenceId: true,
  referenceNo: true,
  referenceType: true,
  status: true,
  totalDebit: true,
  transactionDate: true,
} as const;

const ApprovalTransactionInclude = {
  approvers: {
    orderBy: {
      sequence: 'asc',
    },
  },
};

type ApprovalManagementPrismaClient = {
  accountsPayableVoucher: QueryableSourceDelegate;
  bankDeposit: QueryableSourceDelegate;
  acknowledgementReceipt: SourceDelegate & { findFirst: (args: Record<string, unknown>) => Promise<Record<string, unknown> | null> };
  advancesToSupplier: QueryableSourceDelegate;
  approvalRule: {
    create: (args: Record<string, unknown>) => Promise<unknown>;
    deleteMany: (args: Record<string, unknown>) => Promise<unknown>;
    findFirst: (args: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
    findMany: (args: Record<string, unknown>) => Promise<unknown[]>;
    updateMany: (args: Record<string, unknown>) => Promise<unknown>;
  };
  approvalTransaction: {
    create: (args: Record<string, unknown>) => Promise<unknown>;
    findFirst: (args: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
    findMany: (args: Record<string, unknown>) => Promise<unknown[]>;
    update: (args: Record<string, unknown>) => Promise<unknown>;
  };
  approvalTransactionApprover: {
    createMany: (args: Record<string, unknown>) => Promise<unknown>;
    deleteMany: (args: Record<string, unknown>) => Promise<unknown>;
    update: (args: Record<string, unknown>) => Promise<unknown>;
    updateMany: (args: Record<string, unknown>) => Promise<{ count: number }>;
  };
  approverSetup: {
    findFirst: (args: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
    findMany: (args: Record<string, unknown>) => Promise<unknown[]>;
  };
  approverSetupUser: {
    updateMany: (args: Record<string, unknown>) => Promise<unknown>;
  };
  billing: QueryableSourceDelegate;
  billingInvoice: QueryableSourceDelegate;
  billingStatement: SourceDelegate;
  cashAdvance: QueryableSourceDelegate & {
    findFirst: (args: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
  };
  cashAdvanceDetail: {
    findFirst: (args: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
  };
  cashVoucher: QueryableSourceDelegate;
  collectionReceipt: QueryableSourceDelegate;
  deliveryReceipt: QueryableSourceDelegate;
  disbursementVoucher: QueryableSourceDelegate;
  journalEntryHeader: {
    findFirst: (args: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
    findMany: (args: Record<string, unknown>) => Promise<unknown[]>;
    update: (args: Record<string, unknown>) => Promise<unknown>;
  };
  journalVoucher: SourceDelegate & {
    findFirst: (args: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
    findMany: (args: Record<string, unknown>) => Promise<unknown[]>;
  };
  module: {
    findFirst: (args: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
  };
  officialReceipt: SourceDelegate & { findFirst: (args: Record<string, unknown>) => Promise<Record<string, unknown> | null> };
  pettyCashReplenishment: QueryableSourceDelegate;
  pettyCashVoucher: QueryableSourceDelegate;
  purchaseOrder: QueryableSourceDelegate;
  purchaseRequest: QueryableSourceDelegate;
  salesQuotation: QueryableSourceDelegate;
  serviceQuotation: QueryableSourceDelegate;
  salesOrder: QueryableSourceDelegate;
  provisionalReceipt: SourceDelegate & { findFirst: (args: Record<string, unknown>) => Promise<Record<string, unknown> | null> };
  revolvingFund: QueryableSourceDelegate;
  revolvingFundReplenishment: QueryableSourceDelegate;
  requestForPayment: QueryableSourceDelegate;
  pcfRfCountSheet: QueryableSourceDelegate;
  fundOpening: QueryableSourceDelegate;
  fundLimitRequest: QueryableSourceDelegate;
  postDatedCheckRegistry: QueryableSourceDelegate;
  serviceInvoice: SourceDelegate & QueryableSourceDelegate;
  salesInvoice: SourceDelegate & QueryableSourceDelegate;
};

type SourceDelegate = {
  updateMany: (args: Record<string, unknown>) => Promise<{ count: number }>;
};

type QueryableSourceDelegate = SourceDelegate & {
  findFirst: (args: Record<string, unknown>) => Promise<Record<string, unknown> | null>;
  findMany: (args: Record<string, unknown>) => Promise<unknown[]>;
  update: (args: Record<string, unknown>) => Promise<unknown>;
};

type ApproverSetupWithUsers = {
  id: string;
  approvers: Array<{
    userId: number;
  }>;
};

type JournalEntryHeaderPayload = {
  branchUnitId: number | null;
  companyId: number;
  createdAt: Date;
  id: bigint;
  isJournalEntryBacked?: boolean;
  jeno: bigint;
  remarks: string | null;
  referenceId: bigint;
  referenceNo: string | null;
  referenceType: string;
  sourceStatus?: string;
  status: string;
  totalDebit: Prisma.Decimal | number | string;
  transactionDate: Date;
};

type PettyCashVoucherApprovalSource = {
  amount: Prisma.Decimal;
  branchUnitId: number | null;
  companyId: number;
  createdAt: Date;
  documentDate: Date;
  id: bigint;
  remarks: string | null;
  status: PettyCashVoucherStatus;
  transactionNo: string;
};

type PettyCashReplenishmentApprovalSource = {
  amount: Prisma.Decimal;
  branchUnitId: number | null;
  companyId: number;
  createdAt: Date;
  documentDate: Date;
  id: bigint;
  remarks: string | null;
  status: PettyCashReplenishmentStatus;
  transactionNo: string;
};

const FundOpeningApprovalSelect = {
  authorizedAmount: true,
  companyId: true,
  createdAt: true,
  id: true,
  openingCutoffAt: true,
  remarks: true,
  status: true,
  transactionNo: true,
  fund: { select: { branchUnitId: true } },
} as const;

type FundOpeningApprovalSource = {
  authorizedAmount: Prisma.Decimal;
  companyId: number;
  createdAt: Date;
  id: bigint;
  openingCutoffAt: Date;
  remarks: string | null;
  status: FundOpeningStatus;
  transactionNo: string;
  fund: { branchUnitId: number | null };
};

/** An Existing Fund opening is approved by the size of its authorized allocation; only FOR_APPROVAL is pending. */
function mapFundOpeningApprovalHeader(opening: FundOpeningApprovalSource): JournalEntryHeaderPayload {
  return {
    branchUnitId: opening.fund.branchUnitId ?? null,
    companyId: opening.companyId,
    createdAt: opening.createdAt,
    id: opening.id,
    isJournalEntryBacked: false,
    jeno: 0n,
    remarks: opening.remarks,
    referenceId: opening.id,
    referenceNo: opening.transactionNo,
    referenceType: FundOpeningReferenceType,
    status: opening.status === FundOpeningStatus.FOR_APPROVAL ? ApprovalStatusForApproval : opening.status,
    totalDebit: opening.authorizedAmount,
    transactionDate: opening.openingCutoffAt,
  };
}

const FundLimitApprovalSelect = {
  companyId: true,
  createdAt: true,
  id: true,
  remarks: true,
  requestedAmount: true,
  status: true,
  submittedAt: true,
  transactionNo: true,
  fund: { select: { branchUnitId: true } },
} as const;

type FundLimitApprovalSource = {
  companyId: number;
  createdAt: Date;
  id: bigint;
  remarks: string | null;
  requestedAmount: Prisma.Decimal;
  status: FundLimitRequestStatus;
  submittedAt: Date | null;
  transactionNo: string;
  fund: { branchUnitId: number | null };
};

function mapFundLimitApprovalHeader(request: FundLimitApprovalSource): JournalEntryHeaderPayload {
  return {
    branchUnitId: request.fund.branchUnitId ?? null,
    companyId: request.companyId,
    createdAt: request.createdAt,
    id: request.id,
    isJournalEntryBacked: false,
    jeno: 0n,
    remarks: request.remarks,
    referenceId: request.id,
    referenceNo: request.transactionNo,
    referenceType: FundLimitReferenceType,
    status: request.status === FundLimitRequestStatus.FOR_APPROVAL ? ApprovalStatusForApproval : request.status,
    totalDebit: request.requestedAmount,
    transactionDate: request.submittedAt ?? request.createdAt,
  };
}

const PostDatedCheckApprovalSelect = {
  branchUnitId: true,
  companyId: true,
  createdAt: true,
  id: true,
  registryDate: true,
  registryNo: true,
  remarks: true,
  status: true,
  totalAmount: true,
} as const;

type PostDatedCheckApprovalSource = {
  branchUnitId: number;
  companyId: number;
  createdAt: Date;
  id: bigint;
  registryDate: Date;
  registryNo: string;
  remarks: string | null;
  status: PostDatedCheckStatus;
  totalAmount: Prisma.Decimal;
};

function mapPostDatedCheckApprovalHeader(registry: PostDatedCheckApprovalSource): JournalEntryHeaderPayload {
  return {
    branchUnitId: registry.branchUnitId,
    companyId: registry.companyId,
    createdAt: registry.createdAt,
    id: registry.id,
    isJournalEntryBacked: false,
    jeno: 0n,
    remarks: registry.remarks,
    referenceId: registry.id,
    referenceNo: registry.registryNo,
    referenceType: PostDatedCheckReferenceType,
    status: registry.status === PostDatedCheckStatus.FOR_APPROVAL ? ApprovalStatusForApproval : registry.status,
    totalDebit: registry.totalAmount,
    transactionDate: registry.registryDate,
  };
}

const PcfRfCountSheetApprovalSelect = {
  authorizedFundAmount: true,
  branchUnitId: true,
  companyId: true,
  countDate: true,
  createdAt: true,
  id: true,
  remarks: true,
  sheetNo: true,
  status: true,
} as const;

type PcfRfCountSheetApprovalSource = {
  authorizedFundAmount: Prisma.Decimal;
  branchUnitId: number | null;
  companyId: number;
  countDate: Date;
  createdAt: Date;
  id: bigint;
  remarks: string | null;
  sheetNo: string;
  status: PcfRfCountSheetStatus;
};

/**
 * Approval rule amounts for a count sheet use the authorized fund amount (the size of the fund being counted).
 * Only a FOR_APPROVAL sheet is pending; a recalled or cancelled sheet reports its own status so actions are refused.
 */
function mapPcfRfCountSheetApprovalHeader(sheet: PcfRfCountSheetApprovalSource): JournalEntryHeaderPayload {
  return {
    branchUnitId: sheet.branchUnitId ?? null,
    companyId: sheet.companyId,
    createdAt: sheet.createdAt,
    id: sheet.id,
    isJournalEntryBacked: false,
    jeno: 0n,
    remarks: sheet.remarks,
    referenceId: sheet.id,
    referenceNo: sheet.sheetNo,
    referenceType: PcfRfCountSheetReferenceType,
    status: sheet.status === PcfRfCountSheetStatus.FOR_APPROVAL ? ApprovalStatusForApproval : sheet.status,
    totalDebit: sheet.authorizedFundAmount,
    transactionDate: sheet.countDate,
  };
}

type RequestForPaymentApprovalSource = {
  amount: Prisma.Decimal;
  branchUnitId?: number | null;
  companyId: number;
  createdAt: Date;
  documentDate: Date;
  id: bigint;
  remarks: string | null;
  status: RequestForPaymentStatus;
  transactionNo: string;
};

type RevolvingFundApprovalSource = {
  amount: Prisma.Decimal;
  companyId: number;
  createdAt: Date;
  documentDate: Date;
  id: bigint;
  remarks: string | null;
  status: RevolvingFundStatus;
  transactionNo: string;
};

type RevolvingFundReplenishmentApprovalSource = {
  amount: Prisma.Decimal;
  companyId: number;
  createdAt: Date;
  documentDate: Date;
  id: bigint;
  remarks: string | null;
  status: RevolvingFundReplenishmentStatus;
  transactionNo: string;
};

type AdvanceToSupplierApprovalSource = {
  amount: Prisma.Decimal;
  companyId: number;
  createdAt: Date;
  documentDate: Date;
  id: bigint;
  remarks: string | null;
  status: AdvancesToSuppliers;
  transactionNo: string;
};

type CashAdvanceApprovalSource = {
  amount: Prisma.Decimal;
  branchUnitId?: number | null;
  companyId: number;
  createdAt: Date;
  documentDate: Date;
  id: bigint;
  remarks: string | null;
  status: CashAdvanceStatus;
  transactionNo: string;
};

type PurchaseRequestApprovalSource = {
  branchUnitId: number;
  companyId: number;
  createdAt: Date;
  entries: Array<{ cost: Prisma.Decimal; qty: Prisma.Decimal }>;
  id: bigint;
  prDate: Date;
  remarks: string | null;
  status: string;
  transNo: string;
};

type PurchaseOrderApprovalSource = {
  branchUnitId: number;
  companyId: number;
  createdAt: Date;
  entries: Array<{ netAmount: Prisma.Decimal }>;
  id: bigint;
  poDate: Date;
  remarks: string | null;
  status: string;
  transNo: string;
};

type SalesQuotationApprovalSource = {
  branchUnitId: number;
  companyId: number;
  createdAt: Date;
  formValues: Prisma.JsonValue;
  grossAmount: Prisma.Decimal;
  id: bigint;
  quotationDate: Date;
  status: string;
  transactionNo: string;
};

type SalesOrderApprovalSource = {
  branchUnitId: number;
  companyId: number;
  createdAt: Date;
  formValues: Prisma.JsonValue;
  grossAmount: Prisma.Decimal;
  id: bigint;
  orderDate: Date;
  status: string;
  transactionNo: string;
};

type SalesInvoiceApprovalSource = {
  branchUnitId: number;
  companyId: number;
  createdAt: Date;
  grossAmount: Prisma.Decimal;
  id: bigint;
  invoiceDate: Date;
  remarks: string | null;
  status: string;
  transactionNo: string;
};

type DeliveryReceiptApprovalSource = {
  branchUnitId: number;
  companyId: number;
  createdAt: Date;
  documentDate: Date;
  id: bigint;
  remarks: string | null;
  salesOrder: { grossAmount: Prisma.Decimal } | null;
  salesOrderLinks?: { salesOrder: { grossAmount: Prisma.Decimal } }[];
  status: string;
  transactionNo: string;
};

/** A DR can deliver many SOs: its approval amount is the total of every linked SO (legacy DRs: the header SO). */
function deliveryReceiptApprovalAmount(receipt: DeliveryReceiptApprovalSource) {
  const links = receipt.salesOrderLinks ?? [];
  if (!links.length) return receipt.salesOrder?.grossAmount ?? new Prisma.Decimal(0);
  return links.reduce((total, link) => total.plus(link.salesOrder.grossAmount), new Prisma.Decimal(0));
}

type DisbursementVoucherApprovalSource = {
  amount: Prisma.Decimal;
  branchUnitId: number | null;
  companyId: number;
  createdAt: Date;
  id: bigint;
  remarks: string | null;
  documentDate: Date;
  transactionNo: string;
};

type ApprovalTransactionPayload = {
  amount: Prisma.Decimal | number | string;
  approvers: ApprovalTransactionApproverPayload[];
  createdAt: Date;
  id: string;
  moduleScope: string;
  referenceNo: string;
  ruleId: string | null;
  ruleName: string;
  moduleName: string;
  isSequential: boolean;
  status: string;
  updatedAt: Date;
};

type ApprovalTransactionApproverPayload = {
  approvedAt: Date | null;
  remarks: string | null;
  sequence: number;
  status: string;
  user?: {
    id: number;
    name: string;
  };
  userId: number;
};

type ApprovalContext = {
  amount: Prisma.Decimal;
  displayReferenceNo: string;
  header: JournalEntryHeaderPayload;
  progress: ApprovalTransactionPayload;
  rule: ApprovalRulePayload;
};

function hasSameApprovalPath(approvers: ApprovalTransactionApproverPayload[], approvalPath: RuleApprovalPathEntry[]) {
  const sortedApprovers = [...approvers].sort((first, second) => first.sequence - second.sequence);

  return (
    sortedApprovers.length === approvalPath.length &&
    sortedApprovers.every((approver, index) => {
      const pathEntry = approvalPath[index];

      return pathEntry && approver.sequence === pathEntry.sequence && approver.userId === pathEntry.userId;
    })
  );
}

function getJournalEntryDisplayReferenceNo(header: JournalEntryHeaderPayload, sourceReferenceNos: Map<string, string>) {
  const sourceReferenceNo = sourceReferenceNos.get(getSourceReferenceKey(header.referenceType, header.referenceId));

  if (sourceReferenceNo) {
    return sourceReferenceNo;
  }

  return header.referenceNo?.trim() || `JE-${header.jeno.toString()}`;
}

function getApprovalStateReferenceNo(header: JournalEntryHeaderPayload) {
  return `${header.referenceType}-${header.referenceId.toString()}`;
}

function getApprovalModuleScope(referenceType: string) {
  if (referenceType === 'BILL') return 'B';
  if (referenceType === 'SALE') return 'SI';
  // Fund openings use the Funds rules; 'FOPN' is only the approval reference type.
  if (referenceType === FundOpeningReferenceType) return 'FUND';
  if (referenceType === FundLimitReferenceType) return 'FUND';
  return referenceType;
}

function getSourceReferenceKey(referenceType: string, referenceId: bigint) {
  return `${referenceType}-${referenceId.toString()}`;
}

function parseJournalEntryHeaderId(transactionId: string) {
  const trimmed = transactionId.trim();

  if (!/^\d+$/.test(trimmed)) {
    throw new BadRequestException('Approval transaction id is invalid.');
  }

  return BigInt(trimmed);
}

function mapRequestForPaymentApprovalHeader(request: RequestForPaymentApprovalSource): JournalEntryHeaderPayload {
  return {
    branchUnitId: request.branchUnitId ?? null,
    companyId: request.companyId,
    createdAt: request.createdAt,
    id: request.id,
    isJournalEntryBacked: false,
    jeno: 0n,
    remarks: request.remarks,
    referenceId: request.id,
    referenceNo: request.transactionNo,
    referenceType: RequestForPaymentReferenceType,
    status: ApprovalStatusForApproval,
    totalDebit: request.amount,
    transactionDate: request.documentDate,
  };
}

function parseDirectApprovalSourceId(transactionId: string) {
  const match = transactionId
    .trim()
    .toUpperCase()
    .match(/^([A-Z]+)[:-](\d+)$/);

  if (!match?.[1] || !match[2]) {
    return null;
  }

  return {
    referenceId: BigInt(match[2]),
    referenceType: match[1],
  };
}

function normalizeApprovalActionRemarks(remarks: string | null | undefined) {
  const normalized = remarks?.trim() ?? '';

  if (normalized.length > ApprovalActionRemarksMaxLength) {
    throw new BadRequestException(`Remarks cannot exceed ${ApprovalActionRemarksMaxLength} characters.`);
  }

  return normalized || null;
}

function getApprovedSourceTransactionData(referenceType: string, userId: number, now: Date) {
  if (referenceType === 'APV') {
    return {
      closedAt: now,
      closedByUserId: userId,
      status: AccountsPayableVoucherStatus.POSTED,
      updatedByUserId: userId,
    };
  }

  if (referenceType === SalesQuotationReferenceType) {
    return {
      status: 'Approved',
      approvedAt: now,
      updatedByUserId: userId,
    };
  }

  if (referenceType === ServiceQuotationReferenceType) {
    return { status: 'Approved', approvedAt: now, updatedByUserId: userId };
  }

  if (referenceType === SalesOrderReferenceType) {
    return {
      status: 'Approved',
      approvedAt: now,
      updatedByUserId: userId,
    };
  }

  if (referenceType === 'SALE') {
    return {
      status: 'Approved',
      approvedAt: now,
      updatedByUserId: userId,
    };
  }

  if (referenceType === 'DR') {
    return {
      status: 'Posted',
      postedAt: now,
      updatedByUserId: userId,
    };
  }

  if (referenceType === RequestForPaymentReferenceType) {
    // A request has no posting; approval only marks it Approved.
    return {
      approvedAt: now,
      approvedByUserId: userId,
      status: RequestForPaymentStatus.APPROVED,
      updatedByUserId: userId,
    };
  }

  if (referenceType === FundLimitReferenceType) {
    return { approvedAt: now, approvedByUserId: userId, status: FundLimitRequestStatus.APPROVED, updatedByUserId: userId };
  }

  if (referenceType === FundOpeningReferenceType) {
    // An opening has no posting; FundOpeningService.activate applies it after this status change.
    return { approvedAt: now, approvedByUserId: userId, status: FundOpeningStatus.APPROVED, updatedByUserId: userId };
  }

  if (referenceType === PcfRfCountSheetReferenceType) {
    // A count sheet has no posting; approval only finalizes it.
    return {
      approvedAt: now,
      approvedByUserId: userId,
      status: PcfRfCountSheetStatus.APPROVED,
      updatedByUserId: userId,
    };
  }

  if (
    referenceType === 'PCV' ||
    referenceType === 'PCR' ||
    referenceType === 'RF' ||
    referenceType === 'RFR' ||
    referenceType === 'ATS' ||
    referenceType === 'CA'
  ) {
    return {
      approvedAt: now,
      approvedByUserId: userId,
      postedAt: now,
      postedByUserId: userId,
      status: getPostedSourceStatus(referenceType),
      updatedByUserId: userId,
    };
  }

  return {
    postedAt: now,
    postedByUserId: userId,
    status: getPostedSourceStatus(referenceType),
    updatedByUserId: userId,
  };
}

function getDisapprovedSourceTransactionData(referenceType: string, userId: number, now: Date) {
  if (referenceType === 'APV') {
    return {
      approvedAt: null,
      approvedByUserId: null,
      closedAt: null,
      closedByUserId: null,
      disapprovedAt: now,
      disapprovedByUserId: userId,
      status: AccountsPayableVoucherStatus.DISAPPROVED,
      updatedByUserId: userId,
    };
  }

  if (referenceType === SalesQuotationReferenceType) {
    return {
      status: 'Disapproved',
      updatedByUserId: userId,
    };
  }

  if (referenceType === ServiceQuotationReferenceType) {
    return { status: 'Disapproved', updatedByUserId: userId };
  }

  if (referenceType === SalesOrderReferenceType) {
    return {
      status: 'Disapproved',
      updatedByUserId: userId,
    };
  }

  if (referenceType === 'SALE') {
    return {
      status: 'Disapproved',
      updatedByUserId: userId,
    };
  }

  if (referenceType === 'DR') {
    return {
      status: 'Disapproved',
      updatedByUserId: userId,
    };
  }

  return {
    disapprovedAt: now,
    disapprovedByUserId: userId,
    status: getDisapprovedSourceStatus(referenceType),
    updatedByUserId: userId,
  };
}

function getReturnedSourceTransactionData(referenceType: string, userId: number, now: Date) {
  const updatedBy = { updatedByUserId: userId };
  const clearedPosting = { postedAt: null, postedByUserId: null };
  const clearedApproval = { approvedAt: null, approvedByUserId: null };
  const clearedDisapproval = { disapprovedAt: null, disapprovedByUserId: null };
  const clearedSubmission = { submittedAt: null, submittedByUserId: null };

  switch (referenceType) {
    case 'PR':
      return { ...updatedBy, ...clearedPosting, disapprovedAt: null, disapprovedByUserId: null, status: PurchaseRequestStatus.RETURNED_FOR_REVISION };
    case 'PO':
      return { ...updatedBy, ...clearedPosting, disapprovedAt: null, disapprovedByUserId: null, status: 'DRAFT' };
    case 'APV':
      return {
        ...updatedBy,
        ...clearedApproval,
        ...clearedDisapproval,
        closedAt: null,
        closedByUserId: null,
        status: AccountsPayableVoucherStatus.DRAFT,
      };
    case 'SQ':
      return { ...updatedBy, approvedAt: null, status: 'Open' };
    case 'SQS':
      return { ...updatedBy, approvedAt: null, status: 'DRAFT' };
    case 'SVI':
      return { ...updatedBy, ...clearedApproval, ...clearedDisapproval, ...clearedPosting, status: ServiceInvoiceStatus.DRAFT };
    case 'SO':
      return { ...updatedBy, approvedAt: null, status: 'Open' };
    case 'DR':
      return { ...updatedBy, postedAt: null, status: 'Draft' };
    case 'JV':
      return { ...updatedBy, ...clearedPosting, ...clearedDisapproval, status: JournalVoucherStatus.DRAFT };
    case 'CV':
      return { ...updatedBy, ...clearedApproval, ...clearedDisapproval, ...clearedPosting, status: CashVoucherStatus.DRAFT };
    case 'DV':
      return { ...updatedBy, ...clearedApproval, ...clearedDisapproval, ...clearedPosting, status: DisbursementVoucherStatus.DRAFT };
    case 'PCV':
      return { ...updatedBy, ...clearedApproval, ...clearedDisapproval, ...clearedPosting, status: PettyCashVoucherStatus.DRAFT };
    case 'PCR':
      return { ...updatedBy, ...clearedApproval, ...clearedDisapproval, ...clearedPosting, status: PettyCashReplenishmentStatus.DRAFT };
    case 'RF':
      return { ...updatedBy, ...clearedApproval, ...clearedDisapproval, ...clearedPosting, status: RevolvingFundStatus.DRAFT };
    case 'RFR':
      return { ...updatedBy, ...clearedApproval, ...clearedDisapproval, ...clearedPosting, status: RevolvingFundReplenishmentStatus.DRAFT };
    case 'RFP':
      return { ...updatedBy, ...clearedApproval, ...clearedDisapproval, status: RequestForPaymentStatus.DRAFT };
    case 'PRCS':
      return { ...updatedBy, ...clearedApproval, ...clearedDisapproval, status: PcfRfCountSheetStatus.DRAFT };
    case 'FOPN':
      return { ...updatedBy, ...clearedApproval, ...clearedDisapproval, submittedAt: null, submittedByUserId: null, status: FundOpeningStatus.DRAFT };
    case 'FLMT':
      return { ...updatedBy, ...clearedApproval, ...clearedDisapproval, status: FundLimitRequestStatus.RETURNED };
    case 'ATS':
      return { ...updatedBy, ...clearedApproval, ...clearedDisapproval, ...clearedPosting, status: AdvancesToSuppliers.DRAFT };
    case 'CA':
      return {
        ...updatedBy,
        ...clearedApproval,
        ...clearedDisapproval,
        ...clearedPosting,
        approvedAmount: null,
        returnedForCorrectionAt: now,
        status: CashAdvanceStatus.DRAFT,
      };
    case 'SALE':
      return { ...updatedBy, approvedAt: null, status: 'Draft' };
    case 'OR':
      return { ...updatedBy, ...clearedApproval, ...clearedDisapproval, ...clearedPosting, ...clearedSubmission, status: OfficialReceiptStatus.DRAFT };
    case 'CR':
      return { ...updatedBy, ...clearedApproval, ...clearedDisapproval, ...clearedPosting, ...clearedSubmission, status: CollectionReceiptStatus.DRAFT };
    case 'BD':
      return { ...updatedBy, ...clearedPosting, status: BankDepositStatus.DRAFT };
    case PostDatedCheckReferenceType:
      return { ...updatedBy, submittedAt: null, submittedByUserId: null, status: PostDatedCheckStatus.DRAFT };
    case 'AR':
      return { ...updatedBy, ...clearedApproval, ...clearedDisapproval, ...clearedPosting, ...clearedSubmission, status: AcknowledgementReceiptStatus.DRAFT };
    case 'PVR':
      return { ...updatedBy, ...clearedApproval, ...clearedDisapproval, ...clearedPosting, ...clearedSubmission, status: ProvisionalReceiptStatus.DRAFT };
    case 'BI':
      return { ...updatedBy, ...clearedApproval, ...clearedDisapproval, ...clearedPosting, status: BillingInvoiceStatus.DRAFT };
    case 'BILL':
      return { ...updatedBy, ...clearedApproval, ...clearedDisapproval, ...clearedPosting, status: BillingStatus.DRAFT };
    case 'BS':
      return { ...updatedBy, ...clearedApproval, ...clearedDisapproval, ...clearedPosting, status: BillingStatementStatus.DRAFT };
    default:
      throw new BadRequestException(`Returning transactions for revision is not supported yet for ${referenceType}.`);
  }
}

function getPostedSourceStatus(referenceType: string) {
  switch (referenceType) {
    case 'PR':
      return 'POSTED';
    case 'PO':
      return 'POSTED';
    case SalesQuotationReferenceType:
      return 'Approved';
    case ServiceQuotationReferenceType:
      return 'Approved';
    case ServiceInvoiceReferenceType:
      return ServiceInvoiceStatus.POSTED;
    case SalesOrderReferenceType:
      return 'Approved';
    case 'DR':
      return 'Posted';
    case 'JV':
      return JournalVoucherStatus.POSTED;
    case 'CV':
      return CashVoucherStatus.POSTED;
    case 'DV':
      return DisbursementVoucherStatus.POSTED;
    case 'PCV':
      return PettyCashVoucherStatus.APPROVED;
    case 'PCR':
      return PettyCashReplenishmentStatus.APPROVED;
    case 'RF':
      return RevolvingFundStatus.APPROVED;
    case 'RFR':
      return RevolvingFundReplenishmentStatus.APPROVED;
    case 'RFP':
      return RequestForPaymentStatus.APPROVED;
    case 'PRCS':
      return PcfRfCountSheetStatus.APPROVED;
    case 'FOPN':
      return FundOpeningStatus.APPROVED;
    case 'FLMT':
      return FundLimitRequestStatus.APPROVED;
    case 'ATS':
      return AdvancesToSuppliers.POSTED;
    case 'CA':
      return CashAdvanceStatus.POSTED;
    case 'SALE':
      return 'Approved';
    case 'OR':
      return OfficialReceiptStatus.POSTED;
    case 'CR':
      return CollectionReceiptStatus.POSTED;
    case 'BD':
      return BankDepositStatus.POSTED;
    case PostDatedCheckReferenceType:
      return PostDatedCheckStatus.POSTED;
    case 'AR':
      return AcknowledgementReceiptStatus.POSTED;
    case 'PVR':
      return ProvisionalReceiptStatus.POSTED;
    case 'BI':
      return BillingInvoiceStatus.POSTED;
    case 'BILL':
      return BillingStatus.POSTED;
    case 'BS':
      return BillingStatementStatus.POSTED;
    default:
      throw new BadRequestException(`Approval actions are not supported yet for ${referenceType}.`);
  }
}

function getDisapprovedSourceStatus(referenceType: string) {
  switch (referenceType) {
    case 'PR':
      return 'DISAPPROVED';
    case 'PO':
      return 'DISAPPROVED';
    case SalesQuotationReferenceType:
      return 'Disapproved';
    case ServiceQuotationReferenceType:
      return 'Disapproved';
    case ServiceInvoiceReferenceType:
      return ServiceInvoiceStatus.DISAPPROVED;
    case SalesOrderReferenceType:
      return 'Disapproved';
    case 'DR':
      return 'Disapproved';
    case 'JV':
      return JournalVoucherStatus.DISAPPROVED;
    case 'CV':
      return CashVoucherStatus.DISAPPROVED;
    case 'DV':
      return DisbursementVoucherStatus.DISAPPROVED;
    case 'PCV':
      return PettyCashVoucherStatus.DISAPPROVED;
    case 'PCR':
      return PettyCashReplenishmentStatus.DISAPPROVED;
    case 'RF':
      return RevolvingFundStatus.DISAPPROVED;
    case 'RFR':
      return RevolvingFundReplenishmentStatus.DISAPPROVED;
    case 'RFP':
      return RequestForPaymentStatus.DISAPPROVED;
    case 'PRCS':
      return PcfRfCountSheetStatus.DISAPPROVED;
    case 'FOPN':
      return FundOpeningStatus.DISAPPROVED;
    case 'FLMT':
      return FundLimitRequestStatus.DISAPPROVED;
    case 'ATS':
      return AdvancesToSuppliers.DISAPPROVED;
    case 'CA':
      return CashAdvanceStatus.DISAPPROVED;
    case 'SALE':
      return 'Disapproved';
    case 'OR':
      return OfficialReceiptStatus.DISAPPROVED;
    case 'CR':
      return CollectionReceiptStatus.DISAPPROVED;
    case 'BD':
      return BankDepositStatus.DISAPPROVED;
    case PostDatedCheckReferenceType:
      return PostDatedCheckStatus.DISAPPROVED;
    case 'AR':
      return AcknowledgementReceiptStatus.DISAPPROVED;
    case 'PVR':
      return ProvisionalReceiptStatus.DISAPPROVED;
    case 'BI':
      return BillingInvoiceStatus.DISAPPROVED;
    case 'BILL':
      return BillingStatus.DISAPPROVED;
    case 'BS':
      return BillingStatementStatus.DISAPPROVED;
    default:
      throw new BadRequestException(`Approval actions are not supported yet for ${referenceType}.`);
  }
}

/** The official PR/PO number already on the record, or undefined while it still carries a temporary number. */
export function getExistingOfficialPurchaseNumber(source: Record<string, unknown> | null | undefined) {
  const transNo = typeof source?.transNo === 'string' ? source.transNo.trim() : '';
  if (!transNo) return undefined;
  const temporaryId = typeof source?.temporaryId === 'string' ? source.temporaryId.trim() : '';
  const isTemporary = temporaryId ? transNo === temporaryId : /TMP-/i.test(transNo);
  return isTemporary ? undefined : transNo;
}

async function findApprovalSourceBranchUnitId(db: ApprovalManagementPrismaClient, header: JournalEntryHeaderPayload) {
  if (header.referenceType === CashVoucherReferenceType || header.referenceType === RequestForPaymentReferenceType) {
    const args = { where: { companyId: header.companyId, id: header.referenceId }, select: { branchUnitId: true } };
    const voucher = header.referenceType === CashVoucherReferenceType ? await db.cashVoucher.findFirst(args) : await db.requestForPayment.findFirst(args);
    return typeof voucher?.branchUnitId === 'number' ? voucher.branchUnitId : null;
  }
  if (['OR', 'AR', 'PVR'].includes(header.referenceType)) {
    const receipt =
      header.referenceType === 'OR'
        ? await db.officialReceipt.findFirst({ where: { companyId: header.companyId, id: header.referenceId }, select: { branchUnitId: true } })
        : header.referenceType === 'AR'
          ? await db.acknowledgementReceipt.findFirst({ where: { companyId: header.companyId, id: header.referenceId }, select: { branchUnitId: true } })
          : await db.provisionalReceipt.findFirst({ where: { companyId: header.companyId, id: header.referenceId }, select: { branchUnitId: true } });
    return typeof receipt?.branchUnitId === 'number' ? receipt.branchUnitId : null;
  }
  const source =
    header.referenceType === 'PR'
      ? await db.purchaseRequest.findFirst({ where: { companyId: header.companyId, id: header.referenceId }, select: { branchUnitId: true } })
      : header.referenceType === 'PO'
        ? await db.purchaseOrder.findFirst({ where: { companyId: header.companyId, id: header.referenceId }, select: { branchUnitId: true } })
        : header.referenceType === SalesQuotationReferenceType
          ? await db.salesQuotation.findFirst({ where: { companyId: header.companyId, id: header.referenceId }, select: { branchUnitId: true } })
          : header.referenceType === ServiceQuotationReferenceType
            ? await db.serviceQuotation.findFirst({ where: { companyId: header.companyId, id: header.referenceId }, select: { branchUnitId: true } })
            : header.referenceType === ServiceInvoiceReferenceType
              ? await db.serviceInvoice.findFirst({ where: { companyId: header.companyId, id: header.referenceId }, select: { branchUnitId: true } })
              : header.referenceType === SalesOrderReferenceType
                ? await db.salesOrder.findFirst({ where: { companyId: header.companyId, id: header.referenceId }, select: { branchUnitId: true } })
                : header.referenceType === 'DR'
                  ? await db.deliveryReceipt.findFirst({ where: { companyId: header.companyId, id: header.referenceId }, select: { branchUnitId: true } })
                  : header.referenceType === 'APV'
                    ? await db.accountsPayableVoucher.findFirst({
                        where: { companyId: header.companyId, apvId: header.referenceId },
                        select: { branchUnitId: true },
                      })
                    : header.referenceType === 'PCV'
                      ? await db.pettyCashVoucher.findFirst({ where: { companyId: header.companyId, id: header.referenceId }, select: { branchUnitId: true } })
                      : header.referenceType === 'PCR'
                        ? await db.pettyCashReplenishment.findFirst({
                            where: { companyId: header.companyId, id: header.referenceId },
                            select: { branchUnitId: true },
                          })
                        : header.referenceType === 'BILL'
                          ? await db.billing.findFirst({ where: { companyId: header.companyId, id: header.referenceId }, select: { branchUnitId: true } })
                          : header.referenceType === 'CR'
                            ? await db.collectionReceipt.findFirst({
                                where: { companyId: header.companyId, id: header.referenceId },
                                select: { branchUnitId: true },
                              })
                            : header.referenceType === 'JV'
                              ? await db.journalVoucher.findFirst({
                                  where: { companyId: header.companyId, id: header.referenceId },
                                  select: { branchUnitId: true },
                                })
                              : header.referenceType === 'SALE'
                                ? await db.salesInvoice.findFirst({
                                    where: { companyId: header.companyId, id: header.referenceId },
                                    select: { branchUnitId: true },
                                  })
                                : await db.disbursementVoucher.findFirst({
                                    where: { companyId: header.companyId, id: header.referenceId },
                                    select: { branchUnitId: true },
                                  });

  return (source as { branchUnitId?: number | null } | null)?.branchUnitId ?? null;
}

async function isApprovalSourceNumberIssued(
  db: ApprovalManagementPrismaClient,
  moduleCode: string,
  companyId: number,
  branchUnitId: number,
  transactionNumber: string,
  scope: 'all' | 'branch',
) {
  const branchFilter = scope === 'branch' ? { branchUnitId } : {};
  if (moduleCode === CashVoucherReferenceType) {
    return Boolean(await db.cashVoucher.findFirst({ where: { companyId, ...branchFilter, transactionNo: transactionNumber }, select: { id: true } }));
  }
  if (moduleCode === RequestForPaymentReferenceType) {
    // Request for Payment numbers are unique in the whole company.
    return Boolean(await db.requestForPayment.findFirst({ where: { companyId, transactionNo: transactionNumber }, select: { id: true } }));
  }
  if (['OR', 'AR', 'PVR'].includes(moduleCode)) {
    const receipt =
      moduleCode === 'OR'
        ? await db.officialReceipt.findFirst({ where: { companyId, ...branchFilter, transactionNo: transactionNumber }, select: { id: true } })
        : moduleCode === 'AR'
          ? await db.acknowledgementReceipt.findFirst({ where: { companyId, ...branchFilter, transactionNo: transactionNumber }, select: { id: true } })
          : await db.provisionalReceipt.findFirst({ where: { companyId, ...branchFilter, transactionNo: transactionNumber }, select: { id: true } });
    return Boolean(receipt);
  }
  const source =
    moduleCode === 'PR'
      ? await db.purchaseRequest.findFirst({ where: { companyId, ...branchFilter, transNo: transactionNumber }, select: { id: true } })
      : moduleCode === 'PO'
        ? await db.purchaseOrder.findFirst({ where: { companyId, ...branchFilter, transNo: transactionNumber }, select: { id: true } })
        : moduleCode === SalesQuotationReferenceType
          ? await db.salesQuotation.findFirst({ where: { companyId, ...branchFilter, transactionNo: transactionNumber }, select: { id: true } })
          : moduleCode === ServiceQuotationReferenceType
            ? await db.serviceQuotation.findFirst({ where: { companyId, ...branchFilter, transactionNo: transactionNumber }, select: { id: true } })
            : moduleCode === SalesOrderReferenceType
              ? await db.salesOrder.findFirst({ where: { companyId, ...branchFilter, transactionNo: transactionNumber }, select: { id: true } })
              : moduleCode === 'DR'
                ? await db.deliveryReceipt.findFirst({ where: { companyId, ...branchFilter, transactionNo: transactionNumber }, select: { id: true } })
                : moduleCode === 'APV'
                  ? await db.accountsPayableVoucher.findFirst({
                      where: { companyId, ...branchFilter, transactionNo: transactionNumber },
                      select: { apvId: true },
                    })
                  : moduleCode === 'PCV'
                    ? await db.pettyCashVoucher.findFirst({ where: { companyId, ...branchFilter, transactionNo: transactionNumber }, select: { id: true } })
                    : moduleCode === 'PCR'
                      ? await db.pettyCashReplenishment.findFirst({
                          where: { companyId, ...branchFilter, transactionNo: transactionNumber },
                          select: { id: true },
                        })
                      : moduleCode === 'BILL'
                        ? await db.billing.findFirst({ where: { companyId, ...branchFilter, transactionNo: transactionNumber }, select: { id: true } })
                        : moduleCode === 'CR'
                          ? await db.collectionReceipt.findFirst({
                              where: { companyId, ...branchFilter, transactionNo: transactionNumber },
                              select: { id: true },
                            })
                          : moduleCode === 'JV'
                            ? await db.journalVoucher.findFirst({
                                where: { companyId, ...branchFilter, transactionNo: transactionNumber },
                                select: { id: true },
                              })
                            : moduleCode === 'BI'
                              ? await db.billingInvoice.findFirst({
                                  where: { companyId, ...branchFilter, transactionNo: transactionNumber },
                                  select: { id: true },
                                })
                              : moduleCode === 'SALE'
                                ? await db.salesInvoice.findFirst({
                                    where: { companyId, ...branchFilter, transactionNo: transactionNumber },
                                    select: { id: true },
                                  })
                                : await db.disbursementVoucher.findFirst({ where: { companyId, transactionNo: transactionNumber }, select: { id: true } });

  return Boolean(source);
}

async function updateSourceTransaction(db: ApprovalManagementPrismaClient, header: JournalEntryHeaderPayload, data: Record<string, unknown>) {
  switch (header.referenceType) {
    case 'PR':
      return db.purchaseRequest.updateMany({
        where: { companyId: header.companyId, id: header.referenceId },
        data,
      });
    case 'PO':
      return db.purchaseOrder.updateMany({
        where: { companyId: header.companyId, id: header.referenceId },
        data,
      });
    case SalesQuotationReferenceType:
      return db.salesQuotation.updateMany({
        where: { companyId: header.companyId, id: header.referenceId },
        data,
      });
    case ServiceQuotationReferenceType:
      return db.serviceQuotation.updateMany({ where: { companyId: header.companyId, id: header.referenceId }, data });
    case ServiceInvoiceReferenceType:
      return db.serviceInvoice.updateMany({ where: { companyId: header.companyId, id: header.referenceId }, data });
    case SalesOrderReferenceType:
      return db.salesOrder.updateMany({
        where: { companyId: header.companyId, id: header.referenceId },
        data,
      });
    case 'DR':
      return db.deliveryReceipt.updateMany({
        where: { companyId: header.companyId, id: header.referenceId },
        data,
      });
    case 'APV':
      return db.accountsPayableVoucher.updateMany({
        where: {
          apvId: header.referenceId,
          companyId: header.companyId,
        },
        data,
      });
    case 'JV':
      return db.journalVoucher.updateMany({
        where: {
          companyId: header.companyId,
          id: header.referenceId,
        },
        data,
      });
    case 'CV':
      return db.cashVoucher.updateMany({
        where: {
          companyId: header.companyId,
          id: header.referenceId,
        },
        data,
      });
    case 'BD':
      return db.bankDeposit.updateMany({
        where: { companyId: header.companyId, id: header.referenceId, status: BankDepositStatus.FOR_APPROVAL },
        data,
      });
    case PostDatedCheckReferenceType:
      return db.postDatedCheckRegistry.updateMany({
        where: { companyId: header.companyId, id: header.referenceId, status: PostDatedCheckStatus.FOR_APPROVAL },
        data,
      });
    case 'DV':
      return db.disbursementVoucher.updateMany({
        where: {
          companyId: header.companyId,
          id: header.referenceId,
        },
        data,
      });
    case 'PCV':
      return db.pettyCashVoucher.updateMany({
        where: {
          companyId: header.companyId,
          id: header.referenceId,
        },
        data,
      });
    case 'PCR':
      return db.pettyCashReplenishment.updateMany({
        where: {
          companyId: header.companyId,
          id: header.referenceId,
        },
        data,
      });
    case 'RF':
      return db.revolvingFund.updateMany({
        where: {
          companyId: header.companyId,
          id: header.referenceId,
        },
        data,
      });
    case 'FOPN':
      return db.fundOpening.updateMany({ where: { companyId: header.companyId, id: header.referenceId }, data });
    case 'FLMT':
      return db.fundLimitRequest.updateMany({ where: { companyId: header.companyId, id: header.referenceId }, data });
    case 'PRCS':
      return db.pcfRfCountSheet.updateMany({
        where: {
          companyId: header.companyId,
          id: header.referenceId,
        },
        data,
      });
    case 'RFP':
      return db.requestForPayment.updateMany({
        where: {
          companyId: header.companyId,
          id: header.referenceId,
        },
        data,
      });
    case 'RFR':
      return db.revolvingFundReplenishment.updateMany({
        where: {
          companyId: header.companyId,
          id: header.referenceId,
        },
        data,
      });
    case 'ATS':
      return db.advancesToSupplier.updateMany({
        where: {
          companyId: header.companyId,
          id: header.referenceId,
        },
        data,
      });
    case 'CA': {
      const source = (await db.cashAdvance.findFirst({
        where: {
          companyId: header.companyId,
          id: header.referenceId,
        },
        select: {
          transactionNo: true,
        },
      })) as { transactionNo?: string } | null;

      const batchNo = source?.transactionNo ? getBatchTransNo(source.transactionNo) : null;

      const legacyDetail = !batchNo
        ? await db.cashAdvanceDetail.findFirst({
            where: { companyId: header.companyId, id: header.referenceId },
            select: { cashAdvance: { select: { transactionNo: true } } },
          })
        : null;
      const resolvedBatchNo = batchNo ?? (legacyDetail?.cashAdvance as { transactionNo?: string } | undefined)?.transactionNo;

      return db.cashAdvance.updateMany({
        where: {
          companyId: header.companyId,
          ...(resolvedBatchNo ? { transactionNo: resolvedBatchNo } : { id: header.referenceId }),
        },
        data,
      });
    }
    case 'SALE':
      return db.salesInvoice.updateMany({ where: { companyId: header.companyId, id: header.referenceId }, data });
    case 'OR':
      return db.officialReceipt.updateMany({
        where: {
          companyId: header.companyId,
          id: header.referenceId,
        },
        data,
      });
    case 'CR':
      return db.collectionReceipt.updateMany({
        where: {
          companyId: header.companyId,
          id: header.referenceId,
        },
        data,
      });
    case 'AR':
      return db.acknowledgementReceipt.updateMany({
        where: {
          companyId: header.companyId,
          id: header.referenceId,
        },
        data,
      });
    case 'PVR':
      return db.provisionalReceipt.updateMany({
        where: {
          companyId: header.companyId,
          id: header.referenceId,
        },
        data,
      });
    case 'BI':
      return db.billingInvoice.updateMany({
        where: {
          companyId: header.companyId,
          id: header.referenceId,
        },
        data,
      });
    case 'BILL':
      return db.billing.updateMany({
        where: {
          companyId: header.companyId,
          id: header.referenceId,
        },
        data,
      });
    case 'BS':
      return db.billingStatement.updateMany({
        where: {
          companyId: header.companyId,
          id: header.referenceId,
        },
        data,
      });
    default:
      throw new BadRequestException(`Approval actions are not supported yet for ${header.referenceType}.`);
  }
}

function mapApprovalContext(context: ApprovalContext, currentUserId: number, userMap?: Map<number, string>) {
  const approvers = [...context.progress.approvers].sort((first, second) => first.sequence - second.sequence);
  const isTerminal = isTerminalApprovalStatus(context.progress.status);
  const firstPendingApprover = isTerminal ? undefined : approvers.find((approver) => approver.status !== ApprovalStatusApproved);
  const selectedApprover = approvers.find((approver) => approver.userId === currentUserId);
  const isSequential = isSequentialApprovalRule(context.rule);
  const canCurrentUserAct = Boolean(
    !isTerminal && selectedApprover?.status === ApprovalStatusPending && (!isSequential || firstPendingApprover?.userId === currentUserId),
  );
  const currentApprover = isSequential ? firstPendingApprover : canCurrentUserAct ? selectedApprover : firstPendingApprover;
  const blockerName =
    isSequential && !canCurrentUserAct
      ? (firstPendingApprover?.user?.name ?? (firstPendingApprover ? userMap?.get(firstPendingApprover.userId) : undefined))
      : undefined;

  return {
    id:
      context.header.isJournalEntryBacked === false ? `${context.header.referenceType}-${context.header.referenceId.toString()}` : context.header.id.toString(),
    amount: context.amount.toString(),
    moduleScope: getApprovalModuleScope(context.header.referenceType),
    moduleName: context.rule.moduleName || context.header.referenceType,
    referenceNo: context.displayReferenceNo,
    referenceId: context.header.referenceId.toString(),
    remarks: context.header.remarks?.trim() ?? '',
    requestedAt: context.header.createdAt ?? context.header.transactionDate,
    ruleId: context.rule.id,
    ruleName: context.rule.routeName,
    status: context.progress.status || context.header.status,
    canUpdateStatus: canCurrentUserAct,
    isSequential,
    blockerName,
    currentApproverId: currentApprover?.userId ?? null,
    approvers: approvers.map((approver) => ({
      approvedAt: approver.approvedAt,
      name: approver.user?.name ?? userMap?.get(approver.userId) ?? 'Unknown user',
      remarks: approver.remarks,
      sequence: approver.sequence,
      status: approver.status,
      userId: approver.userId,
    })),
  };
}

function mapHistoricalApprovalTransaction(transaction: ApprovalTransactionPayload, userMap: Map<number, string>, displayReferenceNos: Map<string, string>) {
  const reference = parseApprovalStateReferenceNo(transaction.referenceNo);
  const approvers = [...transaction.approvers].sort((first, second) => first.sequence - second.sequence);
  const moduleScope = reference ? getApprovalModuleScope(reference.referenceType) : transaction.moduleScope;
  const status = approvers.some((approver) => approver.status === ApprovalStatusReturnedForRevision) ? ApprovalStatusReturnedForRevision : transaction.status;
  const referenceId = reference?.referenceId.toString();
  const displayReferenceNo = reference
    ? (displayReferenceNos.get(getSourceReferenceKey(reference.referenceType, reference.referenceId)) ?? transaction.referenceNo)
    : transaction.referenceNo;
  const latestRemark =
    [...approvers]
      .reverse()
      .find((approver) => approver.remarks?.trim())
      ?.remarks?.trim() ?? '';

  return {
    id: reference ? `${reference.referenceType}-${reference.referenceId.toString()}` : `history-${transaction.id}`,
    amount: String(transaction.amount),
    moduleScope,
    moduleName: transaction.moduleName || moduleScope,
    referenceNo: displayReferenceNo,
    ...(referenceId ? { referenceId } : {}),
    remarks: latestRemark,
    // The Rule filter groups by ID, so records of a deleted rule are grouped by its name.
    ruleId: transaction.ruleId ?? `deleted:${transaction.ruleName}`,
    ruleName: transaction.ruleName,
    status,
    requestedAt: transaction.createdAt,
    canUpdateStatus: false,
    isSequential: transaction.isSequential,
    blockerName: null,
    currentApproverId: null,
    approvers: approvers.map((approver) => ({
      approvedAt: approver.approvedAt,
      name: approver.user?.name ?? userMap.get(approver.userId) ?? 'Unknown user',
      remarks: approver.remarks,
      sequence: approver.sequence,
      status: approver.status,
      userId: approver.userId,
    })),
  };
}

function parseApprovalStateReferenceNo(value: string) {
  const match = value.trim().match(/^([A-Z]+)-(\d+)$/i);
  if (!match) return null;

  return { referenceType: match[1].toUpperCase(), referenceId: BigInt(match[2]) };
}

function isTerminalApprovalStatus(status: string) {
  return status === ApprovalStatusApproved || status === ApprovalStatusDisapproved;
}

function getBatchTransNo(value: string) {
  const lineMatch = value.trim().match(/^(.*?)-L\d+$/i);
  return lineMatch?.[1] ? lineMatch[1] : value.trim();
}

/** Over-limit details persisted at submission; null when the request was within limits or predates limit evaluation. */
function readFlaggedLimitException(value: Prisma.JsonValue | null | undefined) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.flagged !== true) return null;
  const employee = value.employee && typeof value.employee === 'object' && !Array.isArray(value.employee) ? value.employee : {};
  const type = value.type && typeof value.type === 'object' && !Array.isArray(value.type) ? value.type : {};
  return {
    result: typeof value.result === 'string' ? value.result : null,
    employeeExcess: typeof employee.excess === 'string' ? employee.excess : null,
    typeExcess: typeof type.excess === 'string' ? type.excess : null,
  };
}
