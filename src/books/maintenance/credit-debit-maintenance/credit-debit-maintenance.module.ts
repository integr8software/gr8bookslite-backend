import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { CreditDebitMaintenanceController } from './credit-debit-maintenance.controller';
import { CreditDebitMaintenanceService } from './credit-debit-maintenance.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [CreditDebitMaintenanceController],
  providers: [CreditDebitMaintenanceService],
  exports: [CreditDebitMaintenanceService],
})
export class CreditDebitMaintenanceModule {}
