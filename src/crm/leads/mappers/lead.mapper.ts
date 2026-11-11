import { CrmLead } from '#gr8neo/prisma/crm';
import { LeadItemDto } from '../dto/lead-response.dto';

export function mapCrmLeadToDto(lead: CrmLead): LeadItemDto {
  return {
    id: lead.id.toString(),
    companyId: lead.companyId,
    branchUnitId: lead.branchUnitId,
    leadNo: lead.leadNo,
    companyName: lead.companyName,
    contactPerson: lead.contactPerson,
    position: lead.position,
    email: lead.email,
    contactNo: lead.contactNo,
    address: lead.address,
    status: lead.status,
    source: lead.source,
    customSource: lead.customSource,
    estimatedValue: lead.estimatedValue ? Number(lead.estimatedValue) : 0,
    assignedToUserId: lead.assignedToUserId,
    assignedToName: lead.assignedToName,
    qualificationNotes: lead.qualificationNotes,
    disqualificationReason: lead.disqualificationReason,
    convertedAt: lead.convertedAt ? lead.convertedAt.toISOString() : null,
    convertedAccountId: lead.convertedAccountId ? lead.convertedAccountId.toString() : null,
    convertedContactId: lead.convertedContactId ? lead.convertedContactId.toString() : null,
    convertedOpportunityId: lead.convertedOpportunityId ? lead.convertedOpportunityId.toString() : null,
    notes: lead.notes,
    createdAt: lead.createdAt.toISOString(),
    updatedAt: lead.updatedAt.toISOString(),
  };
}
