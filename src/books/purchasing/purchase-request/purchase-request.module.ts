import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { EmployeePartyLookupModule } from '../../maintenance/party-maintenance/lookups/employee-party-lookup.module';
import { ModuleSettingsModule } from '../../system-administration/module-settings/module-settings.module';
import { PurchaseRequestController } from './purchase-request.controller';
import { PurchaseRequestService } from './purchase-request.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, EmployeePartyLookupModule, ModuleSettingsModule],
  controllers: [PurchaseRequestController],
  providers: [PurchaseRequestService],
})
export class PurchaseRequestModule {}
