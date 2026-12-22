import { FundLimitRequestStatus, Prisma } from '#gr8neo/prisma/books';
import { SystemGeneratedAuditLabel } from '../../../../common/utils/audit-user.util';
import { CustodianPartySelect, partyDisplayName } from '../../../cash-disbursements/pcf-rf-count-sheet/utils/pcf-rf-custodian.util';

export const FundInclude = {
  custodianParty: { select: CustodianPartySelect },
  responsibilityCenter: { select: { id: true, code: true, name: true } },
  project: { select: { id: true, projectCode: true, projectName: true } },
  fundAccount: { select: { id: true, accountCode: true, accountTitle: true } },
  cashOverAccount: { select: { id: true, accountCode: true, accountTitle: true } },
  cashShortAccount: { select: { id: true, accountCode: true, accountTitle: true } },
  limitRequests: {
    where: { status: FundLimitRequestStatus.FOR_APPROVAL },
    select: { id: true, transactionNo: true, requestedAmount: true, status: true },
    take: 1,
  },
} satisfies Prisma.FundInclude;

export type FundWithRelations = Prisma.FundGetPayload<{ include: typeof FundInclude }>;

export function mapFundReference(fund: FundWithRelations) {
  const cashOverAccount = fund.cashOverAccount
    ? { id: fund.cashOverAccount.id.toString(), code: fund.cashOverAccount.accountCode, title: fund.cashOverAccount.accountTitle }
    : null;
  return {
    id: fund.id.toString(),
    fundCode: fund.fundCode,
    fundName: fund.fundName,
    classification: fund.classification,
    accountingMethod: fund.accountingMethod,
    status: fund.status,
    currencyCode: fund.currencyCode,
    branchUnitId: fund.branchUnitId,
    custodian: { id: fund.custodianParty.id.toString(), code: fund.custodianParty.partyCodeNo, name: partyDisplayName(fund.custodianParty) },
    responsibilityCenter: {
      id: fund.responsibilityCenter.id.toString(),
      code: fund.responsibilityCenter.code,
      name: fund.responsibilityCenter.name,
    },
    fundAccount: { id: fund.fundAccount.id.toString(), code: fund.fundAccount.accountCode, title: fund.fundAccount.accountTitle },
    cashOverAccount,
    cashOverShortAccount: cashOverAccount,
    cashShortAccount: fund.cashShortAccount
      ? { id: fund.cashShortAccount.id.toString(), code: fund.cashShortAccount.accountCode, title: fund.cashShortAccount.accountTitle }
      : null,
    project: fund.project ? { id: fund.project.id.toString(), code: fund.project.projectCode, name: fund.project.projectName } : null,
  };
}

export function mapFund(fund: FundWithRelations, userNames: Map<number, string>) {
  return {
    ...mapFundReference(fund),
    remarks: fund.remarks ?? '',
    activatedAt: fund.activatedAt,
    closedAt: fund.closedAt,
    closureInitiatedAt: fund.closureInitiatedAt,
    authorizedLimitAmount: fund.authorizedLimitAmount === null ? null : Number(fund.authorizedLimitAmount),
    pendingLimitRequest: fund.limitRequests[0]
      ? {
          id: fund.limitRequests[0].id.toString(),
          transactionNo: fund.limitRequests[0].transactionNo,
          requestedAmount: Number(fund.limitRequests[0].requestedAmount),
          status: fund.limitRequests[0].status,
        }
      : null,
    authorizedAmount: Number(fund.authorizedAmount),
    expectedCashAmount: Number(fund.expectedCashAmount),
    reservedAmount: Number(fund.reservedAmount),
    availableAmount: Number(fund.availableAmount),
    outstandingPaidAmount: Number(fund.outstandingPaidAmount),
    pendingReplenishmentAmount: Number(fund.pendingReplenishmentAmount),
    balanceRefreshedAt: fund.balanceRefreshedAt,
    createdBy: fund.createdByUserId === null ? SystemGeneratedAuditLabel : (userNames.get(fund.createdByUserId) ?? null),
    createdAt: fund.createdAt,
    updatedBy: (fund.updatedByUserId && userNames.get(fund.updatedByUserId)) ?? null,
    updatedAt: fund.updatedAt,
  };
}
