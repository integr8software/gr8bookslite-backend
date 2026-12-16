import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { AccountDefaultsService } from '../../../financial-setup/account-defaults/account-defaults.service';
import type { UpdateAccountDefaultsDto } from '../../../financial-setup/account-defaults/dto/account-defaults.dto';

/**
 * Cash Voucher Settings (decision 2026-12-11): the Cash on Hand account (CV:CASH_ON_HAND) and the Cash on Hand
 * Group (BM:CASH_ON_HAND_PARENT), stored as company account mappings. `CV_SETTINGS:update` grants view and save.
 */
@Injectable()
export class CashVoucherSettingsService {
  constructor(private readonly accountDefaults: AccountDefaultsService) {}

  getSettings(user: AuthUser) {
    return this.accountDefaults.findAll(user, 'cashVoucher');
  }

  saveSettings(user: AuthUser, dto: UpdateAccountDefaultsDto) {
    return this.accountDefaults.update(user, 'cashVoucher', dto);
  }
}
