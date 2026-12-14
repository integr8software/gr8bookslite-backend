import type { BooksSeedTransaction } from '../../../prisma/books-seed-client';
import { ChartAccount, ChartAccountStatus, DefaultAccountTemplateType, Prisma } from '#gr8neo/prisma/books';
import { EmployeeReimbursementPayableDisbursementTypeName } from '../../financial-setup/disbursement-types/seed/disbursement-type-defaults.seed';
import type {
  PartyAccountingAccountField,
  PartyAccountingAccountIds,
  PartyAccountingAccountOption,
  PartyAccountingAccountOptions,
  PartyAccountingAccountRole,
} from '../types/party-accounting-account.type';

type EmployeeDisbursementType = {
  id: bigint;
  name: string;
  description: string | null;
  expenseCoa: ChartAccount | null;
};

export const PartyAccountingAccountFields = [
  'defaultReceivableAccount',
  'customerAdvanceAccount',
  'defaultPayableAccount',
  'vendorAdvanceAccount',
  'employeePayableAccount',
] as const satisfies readonly PartyAccountingAccountField[];

export const PartyAccountingAccountConfig = {
  defaultReceivableAccount: {
    defaultRole: 'DEFAULT_RECEIVABLE_ACCOUNT',
    selectionGroupRole: 'ACCOUNTS_RECEIVABLE_GROUP',
  },
  customerAdvanceAccount: {
    defaultRole: 'CUSTOMER_ADVANCE_ACCOUNT',
    selectionGroupRole: 'OTHER_CURRENT_LIABILITIES_GROUP',
  },
  defaultPayableAccount: {
    defaultRole: 'DEFAULT_PAYABLE_ACCOUNT',
    selectionGroupRole: 'ACCOUNTS_PAYABLE_GROUP',
  },
  vendorAdvanceAccount: {
    defaultRole: 'VENDOR_ADVANCE_ACCOUNT',
    selectionGroupRole: 'ACCOUNTS_RECEIVABLE_GROUP',
  },
  employeePayableAccount: {
    defaultRole: 'EMPLOYEE_PAYABLE_ACCOUNT',
    selectionGroupRole: 'OTHER_CURRENT_LIABILITIES_GROUP',
  },
} as const satisfies Record<
  PartyAccountingAccountField,
  {
    defaultRole: PartyAccountingAccountRole;
    selectionGroupRole: PartyAccountingAccountRole;
  }
>;

const PartyAccountModuleCode = 'PM';

/** Mapped chart account id per Parties role, from Default Accounts. */
export type PartyAccountRoleIds = ReadonlyMap<string, bigint>;

export async function findPartyAccountRoleIds(client: BooksSeedTransaction, companyId: number): Promise<PartyAccountRoleIds> {
  const mappings = await client.companyAccountMapping.findMany({
    where: { companyId, moduleCode: PartyAccountModuleCode },
    select: { accountRole: true, chartAccountId: true },
  });

  return new Map(mappings.map((mapping) => [mapping.accountRole, mapping.chartAccountId]));
}

export function buildPartyAccountingAccountOptions(
  accounts: ChartAccount[],
  employeeDisbursementTypes: EmployeeDisbursementType[] = [],
  mappedAccountIds: PartyAccountRoleIds = new Map(),
): {
  defaultAccounts: PartyAccountingAccountIds;
  accountOptions: PartyAccountingAccountOptions;
} {
  const defaultAccounts = Object.fromEntries(
    PartyAccountingAccountFields.map((field) => {
      const account = findPartyMappedAccount(accounts, mappedAccountIds, PartyAccountingAccountConfig[field].defaultRole);

      return [field, account?.id.toString() ?? ''];
    }),
  ) as PartyAccountingAccountIds;
  const accountOptions = Object.fromEntries(
    PartyAccountingAccountFields.map((field) => {
      const parentAccount = findPartyMappedAccount(accounts, mappedAccountIds, PartyAccountingAccountConfig[field].selectionGroupRole);
      const options = parentAccount ? findPostingDescendants(accounts, parentAccount.id) : [];

      return [field, options.map(mapPartyAccountingAccountOption)];
    }),
  ) as PartyAccountingAccountOptions;

  const employeeTypes = employeeDisbursementTypes.filter((type) => type.expenseCoa?.isPostingAccount);
  const payableDefault =
    employeeTypes.find((type) => type.name === EmployeeReimbursementPayableDisbursementTypeName) ??
    employeeTypes.find((type) => type.expenseCoa?.id.toString() === defaultAccounts.employeePayableAccount);
  defaultAccounts.employeePayableAccount = payableDefault?.id.toString() ?? '';
  const employeeOptions = employeeTypes.flatMap((type) =>
    type.expenseCoa
      ? [
          {
            ...mapPartyAccountingAccountOption(type.expenseCoa),
            id: type.id.toString(),
            accountName: type.name,
            description: type.description ?? type.expenseCoa.accountTitle,
          },
        ]
      : [],
  );
  accountOptions.employeePayableAccount = employeeOptions;

  return {
    defaultAccounts,
    accountOptions,
  };
}

export async function findPartyAccountingAccountOptions(client: BooksSeedTransaction, companyId: number) {
  const chartAccountFindManyArgs1 = {
    where: { companyId, status: ChartAccountStatus.ACTIVE, deletedAt: null },
    orderBy: [{ accountCode: 'asc' }, { orderNo: 'asc' }, { accountTitle: 'asc' }],
  } satisfies Prisma.ChartAccountFindManyArgs;
  const findManyChartAccount1 = client.chartAccount.findMany<typeof chartAccountFindManyArgs1>;
  const defaultAccountFindManyArgs2 = {
    where: {
      companyId,
      type: DefaultAccountTemplateType.EXPENSE,
      status: ChartAccountStatus.ACTIVE,
      deletedAt: null,
      expenseCoaId: { not: null },
      expenseCoa: { companyId, status: ChartAccountStatus.ACTIVE, deletedAt: null, isPostingAccount: true },
    },
    select: { id: true, name: true, description: true, expenseCoa: true },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  } satisfies Prisma.DefaultAccountFindManyArgs;
  const findManyDefaultAccount2 = client.defaultAccount.findMany<typeof defaultAccountFindManyArgs2>;
  const [accounts, employeeDisbursementTypes, mappedAccountIds] = await Promise.all([
    findManyChartAccount1(chartAccountFindManyArgs1),
    findManyDefaultAccount2(defaultAccountFindManyArgs2),
    findPartyAccountRoleIds(client, companyId),
  ]);

  return buildPartyAccountingAccountOptions(accounts, employeeDisbursementTypes, mappedAccountIds);
}

function findPartyMappedAccount(accounts: ChartAccount[], mappedAccountIds: PartyAccountRoleIds, role: PartyAccountingAccountRole) {
  const accountId = mappedAccountIds.get(role);

  return accountId === undefined ? null : (accounts.find((account) => account.id === accountId) ?? null);
}

function findPostingDescendants(accounts: ChartAccount[], parentId: bigint) {
  const childrenByParentId = new Map<string, ChartAccount[]>();

  for (const account of accounts) {
    if (!account.parentAccountId) {
      continue;
    }

    const parentKey = account.parentAccountId.toString();
    const siblings = childrenByParentId.get(parentKey) ?? [];

    siblings.push(account);
    childrenByParentId.set(parentKey, siblings);
  }

  const descendants: ChartAccount[] = [];
  const visit = (currentParentId: bigint) => {
    for (const child of childrenByParentId.get(currentParentId.toString()) ?? []) {
      if (child.isPostingAccount) {
        descendants.push(child);
      }

      visit(child.id);
    }
  };

  visit(parentId);

  return descendants;
}

function mapPartyAccountingAccountOption(account: ChartAccount): PartyAccountingAccountOption {
  return {
    id: account.id.toString(),
    accountNumber: account.accountCode,
    accountName: account.accountTitle,
    accountType: mapPartyAccountingAccountType(account),
    statementGroup: account.statementSection ?? '',
    statementSection: account.statementSection ?? '',
    normalBalance: account.accountNature === 'CREDIT' ? 'Credit' : 'Debit',
    accountCategory: account.statementSection ?? '',
    description: account.description ?? account.accountTitle,
    status: account.status === ChartAccountStatus.ACTIVE ? 'Active' : 'Inactive',
  };
}

function mapPartyAccountingAccountType(account: ChartAccount) {
  switch (account.accountType) {
    case 'ASSET':
      return 'Assets';
    case 'LIABILITY':
      return 'Liabilities';
    case 'EQUITY':
      return 'Equity';
    case 'REVENUE':
      return 'Revenues';
    case 'EXPENSE':
      return 'Expenses';
    default:
      return '';
  }
}
