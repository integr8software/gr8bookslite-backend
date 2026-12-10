import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { PaymentTypeLookupService } from './lookups/payment-type-lookup.service';
import { PaymentMethodsController } from './payment-methods.controller';
import { PaymentMethodsService } from './payment-methods.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [PaymentMethodsController],
  providers: [PaymentMethodsService, PaymentTypeLookupService],
  exports: [PaymentMethodsService, PaymentTypeLookupService],
})
export class PaymentMethodsModule {}
