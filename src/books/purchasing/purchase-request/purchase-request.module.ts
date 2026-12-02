import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { EmployeePartyLookupModule } from '../../maintenance/party-maintenance/lookups/employee-party-lookup.module';
import { ModuleSettingsModule } from '../../system-administration/module-settings/module-settings.module';
import { PurchaseRequestController } from './purchase-request.controller';
import { PurchaseRequestService } from './purchase-request.service';
import { PurchaseRequestImportAnalysisService } from './purchase-request-import-analysis.service';
import { PurchaseRequestSettingsController } from './settings/purchase-request-settings.controller';
import { PurchaseRequestSettingsService } from './settings/purchase-request-settings.service';

@Module({
  imports: [ConfigModule, PrismaModule, AccessControlModule, AuthModule, EmployeePartyLookupModule, ModuleSettingsModule],
  controllers: [PurchaseRequestController, PurchaseRequestSettingsController],
  providers: [PurchaseRequestService, PurchaseRequestImportAnalysisService, PurchaseRequestSettingsService],
})
export class PurchaseRequestModule {}
