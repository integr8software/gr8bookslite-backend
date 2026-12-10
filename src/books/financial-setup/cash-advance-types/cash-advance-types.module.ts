import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { CashAdvanceTypesController } from './cash-advance-types.controller';
import { CashAdvanceTypesService } from './cash-advance-types.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [CashAdvanceTypesController],
  providers: [CashAdvanceTypesService],
  exports: [CashAdvanceTypesService],
})
export class CashAdvanceTypesModule {}
