import { AppRole } from '../../../../common/enums/app-role.enum';
import { CashVoucherSettingsService } from './cash-voucher-settings.service';

describe('CashVoucherSettingsService', () => {
  const admin = { id: 7, companyId: 3, role: AppRole.SUPER_ADMIN, permissions: [] } as never;
  const account = { id: 21n, accountCode: '1010101001', accountTitle: 'Cash on Hand' };

  function createService(storedSettings: Record<string, unknown> = {}, accountFound: unknown = account) {
    const chartAccount = { findFirst: jest.fn().mockResolvedValue(accountFound) };
    const moduleSettings = {
      readLayers: jest.fn().mockResolvedValue({ company: storedSettings, branch: null }),
      writeLayer: jest.fn(),
    };
    const service = new CashVoucherSettingsService(
      { persistence: { chartAccount } } as never,
      { assertCompanyAccess: jest.fn() } as never,
      moduleSettings as never,
    );
    return { chartAccount, moduleSettings, service };
  }

  it('saves an active posting asset account as the company Default Cash Account', async () => {
    const { chartAccount, moduleSettings, service } = createService({ defaultCashAccountId: '21' });

    const result = await service.saveSettings(admin, { defaultCashAccountId: '21' });

    expect(chartAccount.findFirst.mock.calls[0][0].where).toMatchObject({
      id: 21n,
      companyId: 3,
      isPostingAccount: true,
      accountType: 'ASSET',
      status: 'ACTIVE',
    });
    expect(moduleSettings.writeLayer).toHaveBeenCalledWith(3, null, 'CV', { defaultCashAccountId: '21' }, 7);
    expect(result.defaultCashAccount).toEqual({ accountId: '21', accountCode: '1010101001', accountTitle: 'Cash on Hand' });
  });

  it('rejects an account that is not an active posting asset account', async () => {
    const { moduleSettings, service } = createService({}, null);

    await expect(service.saveSettings(admin, { defaultCashAccountId: '99' })).rejects.toThrow('Select an active posting asset account.');
    expect(moduleSettings.writeLayer).not.toHaveBeenCalled();
  });

  it('needs CV_SETTINGS:update', async () => {
    const { service } = createService();
    const cvUser = { id: 8, companyId: 3, role: AppRole.USER, permissions: ['CV:update'] } as never;

    await expect(service.getSettings(cvUser)).rejects.toThrow('You do not have permission to manage Cash Voucher Settings.');
  });

  it('ignores a stored account that is no longer usable', async () => {
    const { service } = createService({ defaultCashAccountId: '21' }, null);

    await expect(service.findDefaultCashAccount(3)).resolves.toBeNull();
  });
});
