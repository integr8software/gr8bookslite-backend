import { Module } from '@nestjs/common';
import { CrmDashboardModule } from './dashboard/crm-dashboard.module';
import { CrmLeadsModule } from './leads/crm-leads.module';
import { CrmOpportunitiesModule } from './opportunities/crm-opportunities.module';
import { CrmPipelineStagesModule } from './pipeline-stages/crm-pipeline-stages.module';

@Module({
  imports: [CrmDashboardModule, CrmLeadsModule, CrmOpportunitiesModule, CrmPipelineStagesModule],
  exports: [CrmDashboardModule, CrmLeadsModule, CrmOpportunitiesModule, CrmPipelineStagesModule],
})
export class CrmModule {}
