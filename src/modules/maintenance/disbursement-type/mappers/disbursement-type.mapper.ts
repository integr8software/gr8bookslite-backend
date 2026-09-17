import { resolveAuditUserNames, SystemGeneratedAuditLabel } from '../../../../common/utils/audit-user.util';
import type { AuditUserLookupClient } from '../../../../common/interfaces/audit-user-lookup-client.interface';
import type { DisbursementTypePayload, GeneratedDefaultAccount } from '../types/disbursement-type.type';

export function mapDisbursementType(template: DisbursementTypePayload, userNames: Map<number, string> = new Map()) {
  return {
    id: template.id.toString(),
    companyId: template.companyId,
    type: template.type,
    defaultAccountName: template.name,
    description: template.description ?? '',
    status: template.status,
    accountSetupMode: template.accountSetupMode,
    expenseParentCoaId: template.type === 'EXPENSE' ? (template.expenseCoa?.parentAccountId?.toString() ?? null) : null,
    generatedAccounts: [mapGeneratedAccount('EXPENSE', template.expenseCoa), mapGeneratedAccount('REVENUE', template.revenueCoa)].filter(Boolean),
    createdBy: template.createdByUserId === null ? SystemGeneratedAuditLabel : (userNames.get(template.createdByUserId) ?? null),
    createdAt: template.createdAt.toISOString(),
    updatedBy: (template.updatedByUserId && userNames.get(template.updatedByUserId)) ?? null,
    updatedAt: template.updatedAt?.toISOString() ?? null,
    createdByUserId: template.createdByUserId,
    updatedByUserId: template.updatedByUserId,
  };
}

export async function mapDisbursementTypesWithAuditUsers(prisma: AuditUserLookupClient, defaultAccounts: DisbursementTypePayload[]) {
  const userNames = await resolveAuditUserNames(
    prisma,
    defaultAccounts.flatMap((defaultAccount) => [defaultAccount.createdByUserId, defaultAccount.updatedByUserId]),
  );

  return defaultAccounts.map((defaultAccount) => mapDisbursementType(defaultAccount, userNames));
}

function mapGeneratedAccount(role: string, account: GeneratedDefaultAccount | null) {
  if (!account) {
    return null;
  }

  return {
    role,
    chartAccountId: account.id.toString(),
    accountCode: account.accountCode,
    accountTitle: account.accountTitle,
    accountType: account.accountType,
    accountNature: account.accountNature,
    parentAccountId: account.parentAccountId?.toString() ?? null,
    status: account.status,
  };
}
