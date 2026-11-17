import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../auth/auth.module';
import { WorkspaceBillingSubscriptionsController } from './workspace-billing-subscriptions.controller';
import { WorkspaceBillingSubscriptionsService } from './workspace-billing-subscriptions.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [WorkspaceBillingSubscriptionsController],
  providers: [WorkspaceBillingSubscriptionsService],
  exports: [WorkspaceBillingSubscriptionsService],
})
export class WorkspaceBillingSubscriptionsModule {}
