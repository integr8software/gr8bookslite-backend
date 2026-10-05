import { PrismaService } from '../../prisma/prisma.service';
import { stringifyAuditMetadataValue } from './audit-metadata.util';

const AuditActionLabels: Record<string, string> = {
  CREATE: 'Created',
  UPDATE: 'Updated',
  DELETE: 'Deleted',
};

export async function findAuditTrailEvents(
  prisma: PrismaService,
  companyId: number,
  recordId: bigint,
  entityTypes: string[],
  transactionNo: string,
) {
  const logs = await prisma.auditLog.findMany({
    where: { companyId, entityType: { in: entityTypes }, entityId: recordId.toString() },
    include: { actorUser: { select: { name: true } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });

  return logs.map((log) => {
    const metadata = typeof log.metadata === 'object' && log.metadata !== null ? log.metadata : {};
    return {
      action: log.action,
      label: 'label' in metadata ? stringifyAuditMetadataValue(metadata.label) : (AuditActionLabels[log.action] ?? log.action),
      referenceNo: 'referenceNo' in metadata ? stringifyAuditMetadataValue(metadata.referenceNo) : transactionNo,
      actor: log.actorUser?.name || 'System',
      createdAt: log.createdAt,
      remarks:
        'remarks' in metadata
          ? stringifyAuditMetadataValue(metadata.remarks)
          : 'description' in metadata
            ? stringifyAuditMetadataValue(metadata.description)
            : '',
    };
  });
}
