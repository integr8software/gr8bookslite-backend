import type { ProjectTemplate } from '#gr8neo/prisma/books';
import { SystemGeneratedAuditLabel } from '../../../../common/utils/audit-user.util';

export function mapProjectTemplate(template: ProjectTemplate, userNames: Map<number, string>) {
  return {
    id: template.id.toString(),
    templateName: template.templateName,
    projectName: template.projectName ?? '',
    projectBudget: template.projectBudget?.toNumber() ?? null,
    address: template.address ?? '',
    description: template.projectDescription ?? '',
    status: template.status,
    createdBy: template.createdByUserId === null ? SystemGeneratedAuditLabel : (userNames.get(template.createdByUserId) ?? null),
    createdAt: template.createdAt,
    updatedBy: (template.updatedByUserId && userNames.get(template.updatedByUserId)) || null,
    updatedAt: template.updatedAt,
  };
}
