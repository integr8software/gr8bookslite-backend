import { MembershipRole, MembershipStatus } from '#gr8neo/prisma/core';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CorePrismaService } from '../../../prisma/core-prisma.service';
import { WorkspaceAuditLogsService } from './workspace-audit-logs.service';

describe('WorkspaceAuditLogsService read access', () => {
  function createService() {
    const prisma = {
      membership: { findMany: jest.fn() },
      company: { findMany: jest.fn().mockResolvedValue([{ id: 10 }, { id: 20 }]) },
      auditLog: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new WorkspaceAuditLogsService({ persistence: prisma } as unknown as CorePrismaService);
    return { prisma, service };
  }

  it.each([
    { role: MembershipRole.USER, status: MembershipStatus.ACTIVE },
    { role: MembershipRole.ADMIN, status: MembershipStatus.REMOVED },
  ])('does not read logs for a $status $role membership', async (membership) => {
    const { prisma, service } = createService();
    prisma.membership.findMany.mockImplementation(({ where }: { where: { role: MembershipRole; status: MembershipStatus } }) =>
      Promise.resolve(where.role === membership.role && where.status === membership.status ? [{ companyId: 10 }] : []),
    );

    await expect(service.findAll({ id: 1, role: AppRole.USER } as AuthUser)).resolves.toEqual([]);
    expect(prisma.auditLog.findMany).not.toHaveBeenCalled();
  });

  it('scopes logs to companies with active admin memberships', async () => {
    const { prisma, service } = createService();
    prisma.membership.findMany.mockResolvedValue([{ companyId: 10 }]);

    await service.findAll({ id: 1, role: AppRole.ADMIN } as AuthUser);

    expect(prisma.membership.findMany).toHaveBeenCalledWith({
      where: { userId: 1, status: MembershipStatus.ACTIVE, role: MembershipRole.ADMIN },
      select: { companyId: true },
    });
    expect(prisma.auditLog.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { companyId: { in: [10] } } }));
  });

  it('preserves platform-wide Super Admin visibility', async () => {
    const { prisma, service } = createService();

    await service.findAll({ id: 1, role: AppRole.SUPER_ADMIN } as AuthUser);

    expect(prisma.membership.findMany).not.toHaveBeenCalled();
    expect(prisma.auditLog.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: undefined }));
  });
});
