import { BadRequestException } from '@nestjs/common';
import { ChartAccountStatus, DefaultAccountTemplateType, ServiceAccountSetupMode } from '#gr8neo/prisma/books';
import {
  buildCollectionTypeListWhere,
  buildCollectionTypeOrderBy,
  buildDefaultAccountOptionWhere,
  ensureSupportedDefaultAccountType,
  normalizeTemplateDescription,
  validateAccountSetup,
  validateDefaultAccountName,
} from './collection-type-data.util';

describe('collection-type-data.util', () => {
  it('builds default collection type list where clause', () => {
    expect(buildCollectionTypeListWhere(11, {})).toEqual({
      companyId: 11,
      deletedAt: null,
      type: { in: [DefaultAccountTemplateType.COLLECTION] },
    });
  });

  it('builds list where clause with filters and search', () => {
    expect(
      buildCollectionTypeListWhere(11, {
        accountSetupMode: ServiceAccountSetupMode.EXISTING,
        search: ' tuition ',
        status: ChartAccountStatus.ACTIVE,
        type: DefaultAccountTemplateType.COLLECTION,
      }),
    ).toEqual({
      companyId: 11,
      deletedAt: null,
      type: DefaultAccountTemplateType.COLLECTION,
      status: ChartAccountStatus.ACTIVE,
      accountSetupMode: ServiceAccountSetupMode.EXISTING,
      OR: [
        { name: { contains: 'tuition', mode: 'insensitive' } },
        { description: { contains: 'tuition', mode: 'insensitive' } },
        { expenseCoa: { accountCode: { contains: 'tuition', mode: 'insensitive' } } },
        { revenueCoa: { accountCode: { contains: 'tuition', mode: 'insensitive' } } },
        { assetCoa: { accountCode: { contains: 'tuition', mode: 'insensitive' } } },
      ],
    });
  });

  it('builds default and custom order by clauses', () => {
    expect(buildCollectionTypeOrderBy({})).toEqual([{ name: 'asc' }, { id: 'asc' }]);
    expect(buildCollectionTypeOrderBy({ sortBy: 'createdAt', sortDirection: 'desc' })).toEqual([{ createdAt: 'desc' }, { id: 'asc' }]);
  });

  it('builds collection option where clause with default active status', () => {
    expect(buildDefaultAccountOptionWhere(11, { search: ' fees ' }, DefaultAccountTemplateType.COLLECTION)).toEqual({
      companyId: 11,
      deletedAt: null,
      type: DefaultAccountTemplateType.COLLECTION,
      status: ChartAccountStatus.ACTIVE,
      OR: [
        { name: { contains: 'fees', mode: 'insensitive' } },
        { description: { contains: 'fees', mode: 'insensitive' } },
        { expenseCoa: { accountCode: { contains: 'fees', mode: 'insensitive' } } },
        { expenseCoa: { accountTitle: { contains: 'fees', mode: 'insensitive' } } },
        { revenueCoa: { accountCode: { contains: 'fees', mode: 'insensitive' } } },
        { revenueCoa: { accountTitle: { contains: 'fees', mode: 'insensitive' } } },
      ],
    });
  });

  it('validates name, description, supported type, and account setup branches', () => {
    expect(validateDefaultAccountName(' Tuition ')).toBe('Tuition');
    expect(normalizeTemplateDescription('  School fees  ')).toBe('School fees');
    expect(normalizeTemplateDescription('   ')).toBeNull();
    expect(() => ensureSupportedDefaultAccountType(DefaultAccountTemplateType.COLLECTION)).not.toThrow();
    expect(() => validateAccountSetup({ revenueCoaId: '10' }, ServiceAccountSetupMode.EXISTING, { requireExistingAccount: true })).not.toThrow();
  });

  it('throws for invalid name, unsupported type, and missing existing account', () => {
    expect(() => validateDefaultAccountName('   ')).toThrow(new BadRequestException('Collection Type Name is required.'));
    expect(() => ensureSupportedDefaultAccountType(DefaultAccountTemplateType.EXPENSE)).toThrow(new BadRequestException('Collection type must be Collection.'));
    expect(() => validateAccountSetup({ revenueCoaId: '   ' }, ServiceAccountSetupMode.EXISTING, { requireExistingAccount: true })).toThrow(
      new BadRequestException('Account is required when selecting an existing account.'),
    );
  });
});
