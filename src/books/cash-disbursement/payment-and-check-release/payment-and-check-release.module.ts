import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { DisbursementVoucherModule } from '../disbursement-voucher/disbursement-voucher.module';
import { PaymentAndCheckReleaseController } from './payment-and-check-release.controller';
import { PaymentAndCheckReleaseService } from './payment-and-check-release.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, DisbursementVoucherModule],
  controllers: [PaymentAndCheckReleaseController],
  providers: [PaymentAndCheckReleaseService],
})
export class PaymentAndCheckReleaseModule {}
