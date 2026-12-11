import { Module } from '@nestjs/common';
import { FundsModule } from '../../financial-setup/funds/funds.module';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { CompanyCurrencyModule } from '../../../common/currency/company-currency.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { TablePreferencesModule } from '../../../core/table-preferences/table-preferences.module';
import { PettyCashReplenishmentController } from './petty-cash-replenishment.controller';
import { PettyCashReplenishmentService } from './petty-cash-replenishment.service';
import { PettyCashReplenishmentCopySourceService } from './copy-from/petty-cash-replenishment-copy-source.service';
import { RealtimeModule } from '../../../core/realtime/realtime.module';

@Module({
  imports: [RealtimeModule, FundsModule, PrismaModule, AccessControlModule, AuthModule, CompanyCurrencyModule, TablePreferencesModule],
  controllers: [PettyCashReplenishmentController],
  providers: [PettyCashReplenishmentService, PettyCashReplenishmentCopySourceService],
  exports: [PettyCashReplenishmentService, PettyCashReplenishmentCopySourceService],
})
export class PettyCashReplenishmentModule {}
