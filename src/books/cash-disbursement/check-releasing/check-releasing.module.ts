import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { DisbursementVoucherModule } from '../disbursement-voucher/disbursement-voucher.module';
import { CheckReleasingController } from './check-releasing.controller';
import { CheckReleasingService } from './check-releasing.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, DisbursementVoucherModule],
  controllers: [CheckReleasingController],
  providers: [CheckReleasingService],
})
export class CheckReleasingModule {}
