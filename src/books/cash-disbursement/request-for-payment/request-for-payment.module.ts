import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { RequestForPaymentController } from './request-for-payment.controller';
import { RequestForPaymentService } from './request-for-payment.service';
import { RequestForPaymentCopySourceService } from './copy-from/request-for-payment-copy-source.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [RequestForPaymentController],
  providers: [RequestForPaymentService, RequestForPaymentCopySourceService],
  exports: [RequestForPaymentService, RequestForPaymentCopySourceService],
})
export class RequestForPaymentModule {}
