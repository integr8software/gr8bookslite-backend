import { BadRequestException } from '@nestjs/common';
import { ChartAccountStatus, ServiceAccountSetupMode } from '#gr8neo/prisma/books';
import {
  buildCollectionTypeListWhere,
  buildCollectionTypeOptionWhere,
  buildCollectionTypeOrderBy,
  buildReceiptDisbursementTypeOptionWhere,
  normalizeTemplateDescription,
  validateDefaultAccountName,
} from './collection-type-data.util';

describe('collection-type-data.util', () => {
  it('builds default collection type list where clause', () => {
    expect(buildCollectionTypeListWhere(11, {})).toEqual({ companyId: 11, deletedAt: null });
  });

  it('builds list where clause with filters and search', () => {
    expect(
      buildCollectionTypeListWhere(11, {
        accountSetupMode: ServiceAccountSetupMode.EXISTING,
        search: ' tuition ',
        status: ChartAccountStatus.ACTIVE,
        type: 'COLLECTION',
      }),
    ).toEqual({
      companyId: 11,
      deletedAt: null,
      status: ChartAccountStatus.ACTIVE,
      accountSetupMode: ServiceAccountSetupMode.EXISTING,
      OR: [
        { name: { contains: 'tuition', mode: 'insensitive' } },
        { description: { contains: 'tuition', mode: 'insensitive' } },
        { revenueCoa: { accountCode: { contains: 'tuition', mode: 'insensitive' } } },
      ],
    });
  });

  it('builds default and custom order by clauses; a type sort falls back to name', () => {
    expect(buildCollectionTypeOrderBy({})).toEqual([{ name: 'asc' }, { id: 'asc' }]);
    expect(buildCollectionTypeOrderBy({ sortBy: 'createdAt', sortDirection: 'desc' })).toEqual([{ createdAt: 'desc' }, { id: 'asc' }]);
    expect(buildCollectionTypeOrderBy({ sortBy: 'type' })).toEqual([{ name: 'asc' }, { id: 'asc' }]);
  });

  it('builds option where clauses for collection types and receipt disbursement types', () => {
    const base = { companyId: 11, deletedAt: null, status: ChartAccountStatus.ACTIVE };
    const named = [{ name: { contains: 'fees', mode: 'insensitive' } }, { description: { contains: 'fees', mode: 'insensitive' } }];
    expect(buildCollectionTypeOptionWhere(11, { search: ' fees ' })).toEqual({
      ...base,
      OR: [
        ...named,
        { revenueCoa: { accountCode: { contains: 'fees', mode: 'insensitive' } } },
        { revenueCoa: { accountTitle: { contains: 'fees', mode: 'insensitive' } } },
      ],
    });
    expect(buildReceiptDisbursementTypeOptionWhere(11, { search: ' fees ', status: ChartAccountStatus.INACTIVE })).toEqual({
      ...base,
      status: ChartAccountStatus.INACTIVE,
      OR: [
        ...named,
        { expenseCoa: { accountCode: { contains: 'fees', mode: 'insensitive' } } },
        { expenseCoa: { accountTitle: { contains: 'fees', mode: 'insensitive' } } },
      ],
    });
  });

  it('validates name and description', () => {
    expect(validateDefaultAccountName(' Tuition ')).toBe('Tuition');
    expect(normalizeTemplateDescription('  School fees  ')).toBe('School fees');
    expect(normalizeTemplateDescription('   ')).toBeNull();
    expect(() => validateDefaultAccountName('   ')).toThrow(new BadRequestException('Collection Type Name is required.'));
  });
});
