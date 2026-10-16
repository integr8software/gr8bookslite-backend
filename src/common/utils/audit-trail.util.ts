import type { Prisma as CorePrisma } from '#gr8neo/prisma/core';
import type { Prisma as BooksPrisma } from '#gr8neo/prisma/books';
import { writeCapturedTransactionAudit } from '../audit/transaction-audit-context';
import type { AuthUser } from '../interfaces/auth-user.interface';

export type AuditWriteClient =
  | BooksPrisma.TransactionClient
  | CorePrisma.TransactionClient
  | { createAuditLog: (args: any) => Promise<any> }
  | { auditLog: { create: (args: any) => Promise<any> } }
  | any;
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

  const data = {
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
  };

  if ('createAuditLog' in client && typeof (client as any).createAuditLog === 'function') {
    await (client as any).createAuditLog({
      data: {
        ...data,
      },
    });
    return;
  }

  if (!('auditLog' in client)) {
    const metadata = Object.fromEntries(Object.entries(data.metadata).filter(([, value]) => value !== undefined)) as CorePrisma.InputJsonObject;
    writeCapturedTransactionAudit(client, {
      actorUserId: data.actorUserId,
      companyId: data.companyId,
      entityType: data.entityType,
      entityId: data.entityId,
      action: data.action,
      metadata,
    });
    return;
  }

  await (client as any).auditLog.create({
    data: {
      ...data,
    },
  });
}

export async function writeModuleAuditEvent(defaultClient: AuditWriteClient, config: ModuleAuditConfig, input: ServiceAuditInput): Promise<void> {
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

export async function getAuditTrail(client: any, input: GetAuditTrailInput) {
  const where = {
    companyId: input.companyId,
    entityType: Array.isArray(input.entityType) ? { in: input.entityType } : input.entityType,
    entityId: input.entityId.toString(),
  };

  const isCoreLookup = typeof client === 'object' && client !== null && 'findManyAuditLogs' in client;
  const [events, total] = await Promise.all([
    isCoreLookup
      ? client.findManyAuditLogs({
          where,
          include: { actorUser: { select: { name: true } } },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          ...(input.take === undefined ? {} : { take: input.take }),
        })
      : client.auditLog.findMany({
          where,
          include: { actorUser: { select: { name: true } } },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          ...(input.take === undefined ? {} : { take: input.take }),
        }),
    isCoreLookup ? client.countAuditLog({ where }) : client.auditLog.count({ where }),
  ]);

  return {
    events: events.map((event: any) => {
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

export async function getApprovalHistory(prisma: any, input: GetApprovalHistoryInput, core?: any) {
  const approvalClient = prisma && typeof prisma === 'object' && 'persistence' in prisma ? prisma.persistence : prisma;
  const approval = await approvalClient.approvalTransaction.findFirst({
    where: { companyId: input.companyId, moduleScope: input.moduleScope, referenceNo: input.referenceNo },
    include: {
      approvers: {
        orderBy: { sequence: 'asc' },
      },
    },
  });

  let userMap = new Map<number, string>();
  if (approval?.approvers?.length) {
    const approversMissingName = approval.approvers.filter((a: any) => !a.user?.name);
    if (approversMissingName.length && core) {
      const userIds = [...new Set(approversMissingName.map((a: any) => a.userId).filter(Boolean))];
      if (typeof core.auditUserNames === 'function') {
        userMap = await core.auditUserNames(userIds);
      } else if (core.user && typeof core.user.findMany === 'function') {
        const users = await core.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } });
        userMap = new Map(users.map((u: any) => [u.id, u.name]));
      }
    }
  }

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
        approval?.approvers.map((approver: any) => ({
          name: approver.user?.name ?? userMap.get(approver.userId) ?? 'Unknown user',
          sequence: approver.sequence,
          status: approver.status,
          approvedAt: approver.approvedAt?.toISOString() ?? null,
          remarks: approver.remarks,
        })) ?? [],
    },
  };
}
