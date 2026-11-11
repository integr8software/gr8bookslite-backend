import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../common/access/access-control.module';
import { AuthModule } from '../../core/auth/auth.module';
import { PrismaModule } from '../../prisma/prisma.module';
import { CrmPipelineStagesController } from './crm-pipeline-stages.controller';
import { CrmPipelineStagesService } from './crm-pipeline-stages.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [CrmPipelineStagesController],
  providers: [CrmPipelineStagesService],
  exports: [CrmPipelineStagesService],
})
export class CrmPipelineStagesModule {}
