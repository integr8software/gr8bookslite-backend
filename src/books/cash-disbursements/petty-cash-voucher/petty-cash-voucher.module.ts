import { Module } from '@nestjs/common';
import { FundsModule } from '../../financial-setup/funds/funds.module';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { CompanyCurrencyModule } from '../../../common/currency/company-currency.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { TablePreferencesModule } from '../../../core/table-preferences/table-preferences.module';
import { PettyCashVoucherController } from './petty-cash-voucher.controller';
import { PettyCashVoucherService } from './petty-cash-voucher.service';
import { RequestForPaymentModule } from '../request-for-payment/request-for-payment.module';
import { RealtimeModule } from '../../../core/realtime/realtime.module';

@Module({
  imports: [RealtimeModule, FundsModule, PrismaModule, AccessControlModule, AuthModule, CompanyCurrencyModule, TablePreferencesModule, RequestForPaymentModule],
  controllers: [PettyCashVoucherController],
  providers: [PettyCashVoucherService],
  exports: [PettyCashVoucherService],
})
export class PettyCashVoucherModule {}
