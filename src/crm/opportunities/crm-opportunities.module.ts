import { Module } from '@nestjs/common';
import { AccessControlModule } from '../../common/access/access-control.module';
import { AuthModule } from '../../core/auth/auth.module';
import { PrismaModule } from '../../prisma/prisma.module';
import { CrmOpportunitiesController } from './crm-opportunities.controller';
import { CrmOpportunitiesService } from './crm-opportunities.service';

@Module({
  imports: [PrismaModule, AccessControlModule, AuthModule],
  controllers: [CrmOpportunitiesController],
  providers: [CrmOpportunitiesService],
  exports: [CrmOpportunitiesService],
})
export class CrmOpportunitiesModule {}
