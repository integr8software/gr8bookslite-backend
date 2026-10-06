import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthUser } from '../interfaces/auth-user.interface';

export type AuditWriteClient = PrismaService | Prisma.TransactionClient;
export type AuditLogDetails = Record<string, string | number | boolean | null | undefined>;

export type WriteAuditEventInput = {
  actorUserId?: number;
  user?: AuthUser | { id: number };
  companyId: number;
  entityType: string;
  entityId: bigint | string | number;
  action: string;
  module: string;
  referenceNo: string;
  description: string;
  details?: AuditLogDetails;
};

export type ServiceAuditInput = {
  user: AuthUser;
  companyId: number;
  recordId: bigint | string | number;
  transNo: string;
  action: string;
  description: string;
  details?: AuditLogDetails;
  client?: AuditWriteClient;
};

export type ModuleAuditConfig = {
  module: string;
  entityType: string;
};

export type GetAuditTrailInput = {
  companyId: number;
  entityType: string | string[];
  entityId: bigint | string | number;
  take?: number;
};

export type GetApprovalHistoryInput = {
  companyId: number;
  moduleScope: string;
  referenceNo: string;
  record: {
    createdAt: Date;
    updatedAt?: Date | null;
    status: string;
    postedAt?: Date | null;
    disapprovedAt?: Date | null;
    approvedAt?: Date | null;
  };
};

export async function writeAuditEvent(client: AuditWriteClient, input: WriteAuditEventInput): Promise<void> {
  const actorUserId = input.actorUserId ?? input.user?.id;
  if (!actorUserId) {
    throw new Error('Audit log requires actorUserId or user with an id.');
  }

  await client.auditLog.create({
    data: {
      actorUserId: Number(actorUserId),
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

export async function writeModuleAuditEvent(
  defaultClient: AuditWriteClient,
  config: ModuleAuditConfig,
  input: ServiceAuditInput,
): Promise<void> {
  await writeAuditEvent(input.client ?? defaultClient, {
    user: input.user,
    companyId: input.companyId,
    entityType: config.entityType,
    entityId: input.recordId,
    action: input.action,
    module: config.module,
    referenceNo: input.transNo,
    description: input.description,
    details: input.details,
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

export async function getApprovalHistory(prisma: PrismaService, input: GetApprovalHistoryInput) {
  const approval = await prisma.approvalTransaction.findFirst({
    where: { companyId: input.companyId, moduleScope: input.moduleScope, referenceNo: input.referenceNo },
    include: {
      approvers: {
        include: { user: { select: { name: true } } },
        orderBy: { sequence: 'asc' },
      },
    },
  });

  return {
    history: {
      createdAt: input.record.createdAt.toISOString(),
      submittedAt:
        approval?.createdAt.toISOString() ??
        (input.record.status === 'DRAFT' || input.record.status === 'Draft'
          ? null
          : (input.record.updatedAt?.toISOString() ?? input.record.createdAt.toISOString())),
      status: input.record.status,
      postedAt: input.record.postedAt?.toISOString() ?? input.record.approvedAt?.toISOString() ?? null,
      disapprovedAt: input.record.disapprovedAt?.toISOString() ?? null,
      approvers:
        approval?.approvers.map((approver) => ({
          name: approver.user.name,
          sequence: approver.sequence,
          status: approver.status,
          approvedAt: approver.approvedAt?.toISOString() ?? null,
          remarks: approver.remarks,
        })) ?? [],
    },
  };
}

