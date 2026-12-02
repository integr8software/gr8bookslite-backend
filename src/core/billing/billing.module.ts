import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../common/access/access-control.module';
import { AuthModule } from '../auth/auth.module';
import { BillingController } from './billing.controller';
import { BillingService } from './billing.service';
import { PaymongoWebhookController } from './paymongo-webhook.controller';
import { BillingPaymentApplicationService } from './services/billing-payment-application.service';
import { BillingRefundService } from './services/billing-refund.service';
import { PaymongoService } from './services/paymongo.service';
import { PaymongoWebhookService } from './services/paymongo-webhook.service';

@Module({
  imports: [AuthModule, AccessControlModule],
  controllers: [BillingController, PaymongoWebhookController],
  providers: [BillingService, BillingPaymentApplicationService, BillingRefundService, PaymongoService, PaymongoWebhookService],
  exports: [BillingService, BillingPaymentApplicationService, BillingRefundService],
})
export class BillingModule {}
