import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AccessControlModule } from '../../../common/access/access-control.module';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../../core/auth/auth.module';
import { ProjectMaintenanceLookupService } from './lookups/project-maintenance-lookup.service';
import { ProjectMaintenanceController } from './project-maintenance.controller';
import { ProjectMaintenanceService } from './project-maintenance.service';
import { ProjectImportAnalysisService } from './project-import-analysis.service';
import { ProjectTemplatesController } from './templates/project-templates.controller';
import { ProjectTemplatesService } from './templates/project-templates.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule, ConfigModule],
  controllers: [ProjectMaintenanceController, ProjectTemplatesController],
  providers: [ProjectMaintenanceService, ProjectMaintenanceLookupService, ProjectImportAnalysisService, ProjectTemplatesService],
  exports: [ProjectMaintenanceService, ProjectMaintenanceLookupService],
})
export class ProjectMaintenanceModule {}
