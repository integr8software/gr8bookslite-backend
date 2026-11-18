import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { CashAdvanceTypeController } from './cash-advance-type.controller';
import { CashAdvanceTypeService } from './cash-advance-type.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [CashAdvanceTypeController],
  providers: [CashAdvanceTypeService],
  exports: [CashAdvanceTypeService],
})
export class CashAdvanceTypeModule {}
