import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { CompanyCurrencyModule } from '../../../common/currency/company-currency.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { CashAdvanceController } from './cash-advance.controller';
import { CashAdvanceService } from './cash-advance.service';
import { CashAdvanceCopySourceService } from './copy-from/cash-advance-copy-source.service';
import { CashAdvanceSettlementService } from './cash-advance-settlement.service';
import { CashAdvanceLimitService } from './services/cash-advance-limit.service';
import { CashAdvanceReminderService } from './services/cash-advance-reminder.service';
import { CashAdvanceSettingsController } from './settings/cash-advance-settings.controller';
import { CashAdvanceSettingsService } from './settings/cash-advance-settings.service';
import { ModuleSettingsModule } from '../../system-administration/module-settings/module-settings.module';
import { RealtimeModule } from '../../../core/realtime/realtime.module';

@Module({
  imports: [RealtimeModule, PrismaModule, AccessControlModule, AuthModule, ModuleSettingsModule, CompanyCurrencyModule],
  controllers: [CashAdvanceController, CashAdvanceSettingsController],
  providers: [
    CashAdvanceService,
    CashAdvanceCopySourceService,
    CashAdvanceSettlementService,
    CashAdvanceSettingsService,
    CashAdvanceLimitService,
    CashAdvanceReminderService,
  ],
  exports: [CashAdvanceService, CashAdvanceCopySourceService, CashAdvanceSettlementService, CashAdvanceSettingsService, CashAdvanceLimitService],
})
export class CashAdvanceModule {}
