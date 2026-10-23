import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { RequestForPaymentController } from './request-for-payment.controller';
import { RequestForPaymentService } from './request-for-payment.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [RequestForPaymentController],
  providers: [RequestForPaymentService],
  exports: [RequestForPaymentService],
})
export class RequestForPaymentModule {}
