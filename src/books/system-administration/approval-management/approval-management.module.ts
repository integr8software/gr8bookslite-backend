import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { ApprovalManagementController } from './approval-management.controller';
import { ApprovalManagementService } from './approval-management.service';
import { ModuleSettingsModule } from '../module-settings/module-settings.module';
import { RealtimeModule } from '../../../core/realtime/realtime.module';
import { CashAdvanceModule } from '../../cash-disbursement/cash-advance/cash-advance.module';
import { PurchaseOrderModule } from '../../purchasing/purchase-order/purchase-order.module';
import { FundMaintenanceModule } from '../../maintenance/fund-maintenance/fund-maintenance.module';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, ModuleSettingsModule, CashAdvanceModule, RealtimeModule, PurchaseOrderModule, FundMaintenanceModule],
  controllers: [ApprovalManagementController],
  providers: [ApprovalManagementService],
  exports: [ApprovalManagementService],
})
export class ApprovalManagementModule {}
