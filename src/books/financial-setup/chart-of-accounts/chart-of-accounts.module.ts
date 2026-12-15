import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { RealtimeModule } from '../../../core/realtime/realtime.module';
import { ChartOfAccountsController } from './chart-of-accounts.controller';
import { ChartOfAccountsService } from './chart-of-accounts.service';
import { ChartOfAccountsLookupService } from './lookups/chart-of-accounts-lookup.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, RealtimeModule],
  controllers: [ChartOfAccountsController],
  providers: [ChartOfAccountsService, ChartOfAccountsLookupService],
  exports: [ChartOfAccountsService, ChartOfAccountsLookupService],
})
export class ChartOfAccountsModule {}
