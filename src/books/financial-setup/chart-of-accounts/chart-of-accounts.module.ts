import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { RealtimeModule } from '../../../core/realtime/realtime.module';
import { ChartOfAccountsController } from './chart-of-accounts.controller';
import { ChartOfAccountsService } from './chart-of-accounts.service';
import { ChartOfAccountsLookupService } from './lookups/chart-of-accounts-lookup.service';
import { ModuleSettingsModule } from '../../system-administration/module-settings/module-settings.module';
import { ChartOfAccountsSettingsController } from './settings/chart-of-accounts-settings.controller';
import { ChartOfAccountsSettingsService } from './settings/chart-of-accounts-settings.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, ModuleSettingsModule, RealtimeModule],
  controllers: [ChartOfAccountsController, ChartOfAccountsSettingsController],
  providers: [ChartOfAccountsService, ChartOfAccountsLookupService, ChartOfAccountsSettingsService],
  exports: [ChartOfAccountsService, ChartOfAccountsLookupService, ChartOfAccountsSettingsService],
})
export class ChartOfAccountsModule {}
