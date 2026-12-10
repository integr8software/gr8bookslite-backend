import { BadRequestException } from '@nestjs/common';
import { ChartAccountStatus, DefaultAccountTemplateType, ServiceAccountSetupMode } from '#gr8neo/prisma/books';
import {
  buildDefaultAccountOptionWhere,
  buildDisbursementTypeListWhere,
  buildDisbursementTypeOrderBy,
  ensureSupportedDefaultAccountType,
  normalizeTemplateDescription,
  validateAccountSetup,
  validateDefaultAccountName,
} from './disbursement-type-data.util';

describe('disbursement-type-data.util', () => {
  it('builds default disbursement type list where clause', () => {
    expect(buildDisbursementTypeListWhere(11, {})).toEqual({
      companyId: 11,
      deletedAt: null,
      type: { in: [DefaultAccountTemplateType.EXPENSE] },
    });
  });

  it('builds list where clause with filters and search', () => {
    expect(
      buildDisbursementTypeListWhere(11, {
        accountSetupMode: ServiceAccountSetupMode.EXISTING,
        search: ' supplies ',
        status: ChartAccountStatus.ACTIVE,
        type: DefaultAccountTemplateType.EXPENSE,
      }),
    ).toEqual({
      companyId: 11,
      deletedAt: null,
      type: DefaultAccountTemplateType.EXPENSE,
      status: ChartAccountStatus.ACTIVE,
      accountSetupMode: ServiceAccountSetupMode.EXISTING,
      OR: [
        { name: { contains: 'supplies', mode: 'insensitive' } },
        { description: { contains: 'supplies', mode: 'insensitive' } },
        { expenseCoa: { accountCode: { contains: 'supplies', mode: 'insensitive' } } },
        { revenueCoa: { accountCode: { contains: 'supplies', mode: 'insensitive' } } },
        { assetCoa: { accountCode: { contains: 'supplies', mode: 'insensitive' } } },
      ],
    });
  });

  it('builds default and custom order by clauses', () => {
    expect(buildDisbursementTypeOrderBy({})).toEqual([{ name: 'asc' }, { id: 'asc' }]);
    expect(buildDisbursementTypeOrderBy({ sortBy: 'createdAt', sortDirection: 'desc' })).toEqual([{ createdAt: 'desc' }, { id: 'asc' }]);
  });

  it('builds option where clause with default active status', () => {
    expect(buildDefaultAccountOptionWhere(11, { search: ' office ' }, DefaultAccountTemplateType.EXPENSE)).toEqual({
      companyId: 11,
      deletedAt: null,
      type: DefaultAccountTemplateType.EXPENSE,
      status: ChartAccountStatus.ACTIVE,
      OR: [
        { name: { contains: 'office', mode: 'insensitive' } },
        { description: { contains: 'office', mode: 'insensitive' } },
        { expenseCoa: { accountCode: { contains: 'office', mode: 'insensitive' } } },
        { expenseCoa: { accountTitle: { contains: 'office', mode: 'insensitive' } } },
        { revenueCoa: { accountCode: { contains: 'office', mode: 'insensitive' } } },
        { revenueCoa: { accountTitle: { contains: 'office', mode: 'insensitive' } } },
      ],
    });
  });

  it('validates name, description, supported type, and account setup branches', () => {
    expect(validateDefaultAccountName(' Office Supplies ')).toBe('Office Supplies');
    expect(normalizeTemplateDescription('  Expense account  ')).toBe('Expense account');
    expect(normalizeTemplateDescription('   ')).toBeNull();
    expect(() => ensureSupportedDefaultAccountType(DefaultAccountTemplateType.EXPENSE)).not.toThrow();
    expect(() => validateAccountSetup({ expenseCoaId: '10' }, ServiceAccountSetupMode.EXISTING, { requireExistingAccount: true })).not.toThrow();
  });

  it('throws for invalid name, unsupported type, and missing existing account', () => {
    expect(() => validateDefaultAccountName('   ')).toThrow(new BadRequestException('Disbursement Type Name is required.'));
    expect(() => ensureSupportedDefaultAccountType(DefaultAccountTemplateType.COLLECTION)).toThrow(
      new BadRequestException('Disbursement type must be Expense.'),
    );
    expect(() => validateAccountSetup({ expenseCoaId: '   ' }, ServiceAccountSetupMode.EXISTING, { requireExistingAccount: true })).toThrow(
      new BadRequestException('Account is required when selecting an existing account.'),
    );
  });
});
