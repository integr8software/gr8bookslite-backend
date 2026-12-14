import { BadRequestException } from '@nestjs/common';
import { ChartAccountStatus, ServiceAccountSetupMode } from '#gr8neo/prisma/books';
import {
  buildDisbursementTypeListWhere,
  buildDisbursementTypeOptionWhere,
  buildDisbursementTypeOrderBy,
  normalizeTemplateDescription,
  validateDefaultAccountName,
} from './disbursement-type-data.util';

describe('disbursement-type-data.util', () => {
  it('builds default disbursement type list where clause', () => {
    expect(buildDisbursementTypeListWhere(11, {})).toEqual({ companyId: 11, deletedAt: null });
  });

  it('builds list where clause with filters and search', () => {
    expect(
      buildDisbursementTypeListWhere(11, {
        accountSetupMode: ServiceAccountSetupMode.EXISTING,
        search: ' supplies ',
        status: ChartAccountStatus.ACTIVE,
        type: 'EXPENSE',
      }),
    ).toEqual({
      companyId: 11,
      deletedAt: null,
      status: ChartAccountStatus.ACTIVE,
      accountSetupMode: ServiceAccountSetupMode.EXISTING,
      OR: [
        { name: { contains: 'supplies', mode: 'insensitive' } },
        { description: { contains: 'supplies', mode: 'insensitive' } },
        { expenseCoa: { accountCode: { contains: 'supplies', mode: 'insensitive' } } },
      ],
    });
  });

  it('builds default and custom order by clauses; a type sort falls back to name', () => {
    expect(buildDisbursementTypeOrderBy({})).toEqual([{ name: 'asc' }, { id: 'asc' }]);
    expect(buildDisbursementTypeOrderBy({ sortBy: 'createdAt', sortDirection: 'desc' })).toEqual([{ createdAt: 'desc' }, { id: 'asc' }]);
    expect(buildDisbursementTypeOrderBy({ sortBy: 'type', sortDirection: 'desc' })).toEqual([{ name: 'desc' }, { id: 'asc' }]);
  });

  it('builds option where clause with default active status', () => {
    expect(buildDisbursementTypeOptionWhere(11, { search: ' office ' })).toEqual({
      companyId: 11,
      deletedAt: null,
      status: ChartAccountStatus.ACTIVE,
      OR: [
        { name: { contains: 'office', mode: 'insensitive' } },
        { description: { contains: 'office', mode: 'insensitive' } },
        { expenseCoa: { accountCode: { contains: 'office', mode: 'insensitive' } } },
        { expenseCoa: { accountTitle: { contains: 'office', mode: 'insensitive' } } },
      ],
    });
  });

  it('validates name and description', () => {
    expect(validateDefaultAccountName(' Office Supplies ')).toBe('Office Supplies');
    expect(normalizeTemplateDescription('  Expense account  ')).toBe('Expense account');
    expect(normalizeTemplateDescription('   ')).toBeNull();
    expect(() => validateDefaultAccountName('   ')).toThrow(new BadRequestException('Disbursement Type Name is required.'));
  });
});
