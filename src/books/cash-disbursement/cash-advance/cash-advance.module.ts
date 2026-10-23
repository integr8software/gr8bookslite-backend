import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { CashAdvanceController } from './cash-advance.controller';
import { CashAdvanceService } from './cash-advance.service';
import { CashAdvanceCopySourceService } from './copy-from/cash-advance-copy-source.service';
import { CashAdvanceSettlementService } from './cash-advance-settlement.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [CashAdvanceController],
  providers: [CashAdvanceService, CashAdvanceCopySourceService, CashAdvanceSettlementService],
  exports: [CashAdvanceService, CashAdvanceCopySourceService, CashAdvanceSettlementService],
})
export class CashAdvanceModule {}
