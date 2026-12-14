import { booksPersistence } from '../../../../../test/helpers/books-persistence';
import { AccountNature, ChartAccountStatus, ChartAccountType, DefaultAccountTemplateType } from '#gr8neo/prisma/books';
import { AppRole } from '../../../../common/enums/app-role.enum';
import { AccountsPayableVoucherLookupService } from './accounts-payable-voucher-lookup.service';

describe('AccountsPayableVoucherLookupService', () => {
  it('resolves an employee payable Disbursement Type to its chart account for voucher posting', async () => {
    const account = {
      id: 82n,
      accountCode: '2010004005',
      accountTitle: 'Due to Employees',
      accountType: ChartAccountType.LIABILITY,
      accountNature: AccountNature.CREDIT,
      status: ChartAccountStatus.ACTIVE,
      isPostingAccount: true,
    };
    const prisma = {
      chartAccount: { findMany: jest.fn().mockResolvedValue([account]) },
      defaultAccount: {
        findMany: jest.fn().mockResolvedValue([{ id: 902n, name: 'Employee Reimbursement Payable', description: null, expenseCoa: account }]),
      },
      companyAccountMapping: { findMany: jest.fn().mockResolvedValue([{ accountRole: 'EMPLOYEE_PAYABLE_ACCOUNT', chartAccountId: 82n }]) },
    };
    const service = new AccountsPayableVoucherLookupService(...booksPersistence(prisma));
    const result = await service.findPayableAccounts({ companyId: 11, id: 1, role: AppRole.SUPER_ADMIN, permissions: [] } as never);

    expect(result.defaultAccounts.employeePayableAccount).toBe('82');
    expect(result.accountOptions.employeePayableAccount).toEqual([expect.objectContaining({ id: '82', accountName: 'Employee Reimbursement Payable' })]);
  });

  it('returns the employee payable chart account in the AP voucher party lookup', async () => {
    const prisma = {
      party: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 9n,
            partyCodeNo: 'EMP-9',
            firstName: 'Jane',
            lastName: 'Smith',
            partyTypes: ['EMPLOYEE'],
            addresses: [],
            employeePayableDisbursementType: { expenseCoaId: 82n },
          },
        ]),
      },
    };
    const service = new AccountsPayableVoucherLookupService(...booksPersistence(prisma));
    const result = await service.findParties({ companyId: 11, id: 1, role: AppRole.SUPER_ADMIN, permissions: [] } as never);
    expect(result.parties[0].defaultPayableAccount).toBe('82');
  });

  it('returns expense type options with generated chart account details', async () => {
    const prisma = {
      defaultAccount: {
        findMany: jest.fn().mockResolvedValue([
          {
            name: 'Office Supplies',
            description: 'Default office expense',
            expenseCoa: {
              id: 101n,
              accountCode: '5100-001',
              accountTitle: 'Office Supplies Expense',
              accountType: ChartAccountType.EXPENSE,
              accountNature: AccountNature.DEBIT,
            },
          },
          {
            name: 'Incomplete',
            description: null,
            expenseCoa: null,
          },
        ]),
      },
    };
    const service = new AccountsPayableVoucherLookupService(...booksPersistence(prisma));

    const result = await service.findExpenseTypes({ companyId: 11, id: 1, role: AppRole.SUPER_ADMIN, permissions: [] } as never);

    expect(prisma.defaultAccount.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          companyId: 11,
          deletedAt: null,
          type: DefaultAccountTemplateType.EXPENSE,
          status: ChartAccountStatus.ACTIVE,
        },
      }),
    );
    expect(result.accounts).toEqual([
      expect.objectContaining({
        id: '101',
        accountNumber: '5100-001',
        accountName: 'Office Supplies',
        accountType: 'Expenses',
        normalBalance: 'Debit',
        description: 'Default office expense',
        status: 'Active',
      }),
    ]);
  });
});
