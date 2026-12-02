import { Prisma } from '#gr8neo/prisma/books';
import { SystemGeneratedAuditLabel } from '../../../../common/utils/audit-user.util';
import { CustodianPartySelect, partyDisplayName } from '../../../cash-disbursement/pcf-rf-count-sheet/utils/pcf-rf-custodian.util';

export const FundInclude = {
  custodianParty: { select: CustodianPartySelect },
  responsibilityCenter: { select: { id: true, code: true, name: true } },
  project: { select: { id: true, projectCode: true, projectName: true } },
  fundAccount: { select: { id: true, accountCode: true, accountTitle: true } },
  cashOverShortAccount: { select: { id: true, accountCode: true, accountTitle: true } },
} satisfies Prisma.FundInclude;

export type FundWithRelations = Prisma.FundGetPayload<{ include: typeof FundInclude }>;

export function mapFundReference(fund: FundWithRelations) {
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
    cashOverShortAccount: fund.cashOverShortAccount
      ? { id: fund.cashOverShortAccount.id.toString(), code: fund.cashOverShortAccount.accountCode, title: fund.cashOverShortAccount.accountTitle }
      : null,
  };
}

export function mapFund(fund: FundWithRelations, userNames: Map<number, string>) {
  return {
    ...mapFundReference(fund),
    project: fund.project ? { id: fund.project.id.toString(), code: fund.project.projectCode, name: fund.project.projectName } : null,
    remarks: fund.remarks ?? '',
    activatedAt: fund.activatedAt,
    closedAt: fund.closedAt,
    closureInitiatedAt: fund.closureInitiatedAt,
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
