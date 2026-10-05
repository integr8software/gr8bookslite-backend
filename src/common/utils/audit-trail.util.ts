import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

type AuditWriteClient = PrismaService | Prisma.TransactionClient;

type WriteAuditEventInput = {
  actorUserId: number;
  companyId: number;
  entityType: string;
  entityId: bigint;
  action: string;
  module: string;
  referenceNo: string;
  description: string;
  details?: Record<string, string | number | boolean | null>;
};

type GetAuditTrailInput = {
  companyId: number;
  entityType: string | string[];
  entityId: bigint;
  take?: number;
};

export async function writeAuditEvent(client: AuditWriteClient, input: WriteAuditEventInput): Promise<void> {
  await client.auditLog.create({
    data: {
      actorUserId: input.actorUserId,
      companyId: input.companyId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId.toString(),
      metadata: {
        description: input.description,
        module: input.module,
        referenceNo: input.referenceNo,
        ...input.details,
      },
    },
  });
}

export async function getAuditTrail(prisma: PrismaService, input: GetAuditTrailInput) {
  const where = {
    companyId: input.companyId,
    entityType: Array.isArray(input.entityType) ? { in: input.entityType } : input.entityType,
    entityId: input.entityId.toString(),
  };
  const [events, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      include: { actorUser: { select: { name: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...(input.take === undefined ? {} : { take: input.take }),
    }),
    prisma.auditLog.count({ where }),
  ]);

  return {
    events: events.map((event) => {
      const metadata = event.metadata && typeof event.metadata === 'object' && !Array.isArray(event.metadata) ? event.metadata : {};
      const description = 'description' in metadata && typeof metadata.description === 'string' ? metadata.description : event.action;
      return {
        id: event.id.toString(),
        action: event.action,
        actorName: event.actorUser?.name ?? 'Unknown user',
        description,
        createdAt: event.createdAt.toISOString(),
      };
    }),
    total,
  };
}
