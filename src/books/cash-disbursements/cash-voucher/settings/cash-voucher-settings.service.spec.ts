import { CashVoucherSettingsService } from './cash-voucher-settings.service';

describe('CashVoucherSettingsService', () => {
  it('reads and saves the Cash on Hand mappings through the cashVoucher scope', async () => {
    const accountDefaults = { findAll: jest.fn().mockResolvedValue({ roles: [] }), update: jest.fn().mockResolvedValue({ message: 'saved', roles: [] }) };
    const service = new CashVoucherSettingsService(accountDefaults as never);
    const user = { id: 1, companyId: 17 } as never;
    const dto = { mappings: [{ moduleCode: 'CV', accountRole: 'CASH_ON_HAND', chartAccountId: '21' }] };

    await service.getSettings(user);
    await service.saveSettings(user, dto);

    expect(accountDefaults.findAll).toHaveBeenCalledWith(user, 'cashVoucher');
    expect(accountDefaults.update).toHaveBeenCalledWith(user, 'cashVoucher', dto);
  });
});
