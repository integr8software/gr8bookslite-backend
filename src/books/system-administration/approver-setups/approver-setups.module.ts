import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PermissionModule } from '../../../common/access/permissions/permission.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { ApproverSetupsController } from './approver-setups.controller';
import { ApproverSetupsService } from './approver-setups.service';
import { ApproverSetupImportAnalysisService } from './approver-setup-import-analysis.service';

@Module({
  imports: [AccessControlModule, PermissionModule, AuthModule, PrismaModule, ConfigModule],
  controllers: [ApproverSetupsController],
  providers: [ApproverSetupsService, ApproverSetupImportAnalysisService],
})
export class ApproverSetupsModule {}
