import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { BankDepositController } from './bank-deposit.controller';
import { BankDepositService } from './bank-deposit.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [BankDepositController],
  providers: [BankDepositService],
  exports: [BankDepositService],
})
export class BankDepositModule {}
