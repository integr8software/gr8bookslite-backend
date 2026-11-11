import { CrmOpportunity } from '#gr8neo/prisma/crm';
import { OpportunityItemDto } from '../dto/opportunity-response.dto';

export function mapCrmOpportunityToDto(opp: CrmOpportunity): OpportunityItemDto {
  return {
    id: opp.id.toString(),
    companyId: opp.companyId,
    branchUnitId: opp.branchUnitId,
    opportunityNo: opp.opportunityNo,
    title: opp.title,
    description: opp.description,
    stage: opp.stage,
    stageId: opp.stageId ? opp.stageId.toString() : null,
    customStageName: opp.customStageName ?? null,
    stageEnteredAt: opp.stageEnteredAt ? opp.stageEnteredAt.toISOString() : opp.createdAt.toISOString(),
    productName: opp.productName ?? null,
    type: opp.type,
    amount: Number(opp.amount ?? 0),
    probability: opp.probability,
    expectedCloseDate: opp.expectedCloseDate ? opp.expectedCloseDate.toISOString() : null,
    actualCloseDate: opp.actualCloseDate ? opp.actualCloseDate.toISOString() : null,
    accountName: opp.accountName,
    contactPerson: opp.contactPerson,
    contactEmail: opp.contactEmail,
    contactPhone: opp.contactPhone,
    leadId: opp.leadId ? opp.leadId.toString() : null,
    assignedToUserId: opp.assignedToUserId,
    assignedToName: opp.assignedToName,
    winLossReason: opp.winLossReason,
    competitionNotes: opp.competitionNotes,
    notes: opp.notes,
    createdByUserId: opp.createdByUserId,
    updatedByUserId: opp.updatedByUserId,
    createdAt: opp.createdAt.toISOString(),
    updatedAt: opp.updatedAt.toISOString(),
  };
}
