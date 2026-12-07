import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { CashVoucherModule } from '../cash-voucher/cash-voucher.module';
import { DisbursementVoucherModule } from '../disbursement-voucher/disbursement-voucher.module';
import { CashAndCheckReleaseController } from './cash-and-check-release.controller';
import { CashAndCheckReleaseService } from './cash-and-check-release.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, CashVoucherModule, DisbursementVoucherModule],
  controllers: [CashAndCheckReleaseController],
  providers: [CashAndCheckReleaseService],
})
export class CashAndCheckReleaseModule {}
