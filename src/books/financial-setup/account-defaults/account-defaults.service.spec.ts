import { BadRequestException } from '@nestjs/common';
import { ChartAccountStatus, ChartAccountType } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import { booksPersistence } from '../../../../test/helpers/books-persistence';
import { AccountDefaultsService } from './account-defaults.service';

const user = { companyId: 11, id: 7, role: AppRole.SUPER_ADMIN, permissions: [] } as never;

function createPrisma(accounts: unknown[] = [], mappings: unknown[] = [], moduleSettings: Record<string, unknown> = {}) {
  const prisma = {
    chartAccount: { findMany: jest.fn().mockResolvedValue(accounts) },
    companyAccountMapping: { findMany: jest.fn().mockResolvedValue(mappings), upsert: jest.fn().mockReturnValue('upsert') },
    $transaction: jest.fn().mockResolvedValue([]),
  };
  return { prisma, service: new AccountDefaultsService(...booksPersistence(prisma), moduleSettings as never) };
}

const activeGroup = (id: bigint, accountType: ChartAccountType) => ({
  id,
  accountCode: `C${id}`,
  accountTitle: `Account ${id}`,
  status: ChartAccountStatus.ACTIVE,
  deletedAt: null,
  accountType,
  isPostingAccount: false,
});

describe('AccountDefaultsService', () => {
  it('splits roles by screen: Default Accounts (tax included) and the setup wizard', async () => {
    const { service } = createPrisma();
    const general = await service.findAll(user, 'general');
    const setup = await service.findAll(user, 'setup');
    const keys = (roles: Array<{ moduleCode: string; accountRole: string }>) => roles.map((role) => `${role.moduleCode}:${role.accountRole}`);

    expect(keys(general.roles)).toEqual(keys(setup.roles));
    expect(keys(general.roles)).toEqual(expect.arrayContaining(['BM:CASH_ON_HAND_PARENT', 'CV:CASH_ON_HAND', 'BM:CASH_IN_BANK_PARENT', 'CD:REVOLVING_FUND']));
    expect(keys(general.roles)).not.toContain('CD:ACCOUNTS_PAYABLE_PARENT');
    const tax = general.roles.filter((role) => role.moduleCode === 'TXM');
    expect(tax.every((role) => role.section === 'Tax')).toBe(true);
    expect(tax.map((role) => role.label)).toEqual(
      expect.arrayContaining([
        'Input Value Added Tax (VAT)',
        'Output Value Added Tax (VAT)',
        'Value Added Tax (VAT) Payable',
        'Withholding Value Added Tax (VAT) Payable',
        'Final Withholding Income Tax Payable',
      ]),
    );
  });

  it('reports unset required roles and the mapped account', async () => {
    const { service } = createPrisma(
      [],
      [{ moduleCode: 'DSM', accountRole: 'SALES_DISCOUNT_PARENT', chartAccount: activeGroup(5n, ChartAccountType.REVENUE) }],
    );
    const { roles } = await service.findAll(user, 'general');

    expect(roles.find((role) => role.accountRole === 'SALES_DISCOUNT_PARENT')).toMatchObject({ account: { id: '5' }, issue: null });
    expect(roles.find((role) => role.accountRole === 'INVENTORY_PARENT')).toMatchObject({ account: null, issue: 'is not set' });
  });

  it('requires every Default Accounts role (decision 2026-12-18)', async () => {
    const { service } = createPrisma();
    const { roles } = await service.findAll(user, 'general');

    expect(roles.filter((role) => !role.required).map((role) => role.accountRole)).toEqual([]);
    expect(await service.findMissingRequiredRoles(11)).toEqual(
      expect.arrayContaining(['Cash in Bank Group', 'Revolving Fund', 'Cash Over', 'Cash Short', 'Value Added Tax (VAT) Payable']),
    );
  });

  it('saves valid mappings in one transaction', async () => {
    const { prisma, service } = createPrisma([activeGroup(5n, ChartAccountType.REVENUE)]);
    const result = await service.update(user, 'general', {
      mappings: [{ moduleCode: 'DSM', accountRole: 'SALES_DISCOUNT_PARENT', chartAccountId: '5' }],
    });

    expect(prisma.$transaction).toHaveBeenCalledWith(['upsert']);
    expect(prisma.companyAccountMapping.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: expect.objectContaining({ chartAccountId: 5n, updatedByUserId: 7 }) }),
    );
    expect(result.message).toBe('Default Accounts saved.');
  });

  it('rejects an account that does not fit the role, and the hidden supplier payments AP group', async () => {
    const { prisma, service } = createPrisma([{ ...activeGroup(5n, ChartAccountType.EXPENSE) }]);

    await expect(
      service.update(user, 'general', { mappings: [{ moduleCode: 'DSM', accountRole: 'SALES_DISCOUNT_PARENT', chartAccountId: '5' }] }),
    ).rejects.toThrow(new BadRequestException('Sales Discount Group must be a revenue account.'));
    await expect(
      service.update(user, 'general', { mappings: [{ moduleCode: 'CD', accountRole: 'ACCOUNTS_PAYABLE_PARENT', chartAccountId: '5' }] }),
    ).rejects.toThrow(new BadRequestException('Unknown account role CD:ACCOUNTS_PAYABLE_PARENT.'));
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('checks each screen permission: DFA view, COA create', async () => {
    const { service } = createPrisma();
    const member = (permissions: string[]) => ({ companyId: 11, id: 8, role: AppRole.USER, membershipStatus: 'ACTIVE', permissions }) as never;
    const core = (service as unknown as { core: { assertCompanyAccess: jest.Mock } }).core;
    core.assertCompanyAccess = jest.fn().mockResolvedValue(undefined);

    await expect(service.findAll(member(['DFA:view']), 'general')).resolves.toBeDefined();
    await expect(service.update(member(['DFA:view']), 'general', { mappings: [] })).rejects.toThrow('You do not have permission to manage Default Accounts.');
    await expect(service.findAll(member(['DFA:update']), 'setup')).rejects.toThrow('You do not have permission to view Default Accounts.');
    await expect(service.findAll(member(['COA:create']), 'setup')).resolves.toBeDefined();
  });

  it('defaults the Cash Account selection to single', async () => {
    const moduleSettings = { readLayers: jest.fn().mockResolvedValue({ company: {}, branch: null }) };
    const { service } = createPrisma([], [], moduleSettings);

    await expect(service.getCashAccountSelection(user)).resolves.toEqual({ cashAccountSelection: 'single' });
    expect(moduleSettings.readLayers).toHaveBeenCalledWith(11, null, 'CV');
  });

  it('saves the Cash Account selection into the company CV layer, keeping other keys', async () => {
    const moduleSettings = {
      readLayers: jest.fn().mockResolvedValue({ company: { other: true }, branch: null }),
      writeLayer: jest.fn().mockResolvedValue(undefined),
    };
    const { service } = createPrisma([], [], moduleSettings);

    await expect(service.saveCashAccountSelection(user, { cashAccountSelection: 'multiple' })).resolves.toEqual({ cashAccountSelection: 'multiple' });
    expect(moduleSettings.writeLayer).toHaveBeenCalledWith(11, null, 'CV', { other: true, cashAccountSelection: 'multiple' }, 7);
  });

  it('needs DFA update to save the Cash Account selection', async () => {
    const moduleSettings = { readLayers: jest.fn(), writeLayer: jest.fn() };
    const { service } = createPrisma([], [], moduleSettings);
    const core = (service as unknown as { core: { assertCompanyAccess: jest.Mock } }).core;
    core.assertCompanyAccess = jest.fn().mockResolvedValue(undefined);
    const member = { companyId: 11, id: 8, role: AppRole.USER, membershipStatus: 'ACTIVE', permissions: ['DFA:view'] } as never;

    await expect(service.saveCashAccountSelection(member, { cashAccountSelection: 'multiple' })).rejects.toThrow(
      'You do not have permission to manage Default Accounts.',
    );
    expect(moduleSettings.writeLayer).not.toHaveBeenCalled();
  });
});
