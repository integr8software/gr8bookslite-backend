import { TermsMaintenanceService } from './terms-maintenance.service';
import { booksPersistence } from '../../../../test/helpers/books-persistence';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { rememberVerifiedCompanyContext } from '../../../common/access/verified-company-context';

const user = () => ({ id: 7, companyId: 11, role: 'USER' }) as AuthUser;

describe('Books tenant-scoped persistence', () => {
  it('rejects missing Core membership before querying Books', async () => {
    const prisma = { membership: { findUnique: jest.fn().mockResolvedValue(null) }, term: { findMany: jest.fn() } };
    const service = new TermsMaintenanceService(...booksPersistence(prisma));
    await expect(service.findOptions(user(), {})).rejects.toThrow('Company not found');
    expect(prisma.term.findMany).not.toHaveBeenCalled();
  });

  it('uses the guard-verified company instead of a supplied companyId with no duplicate membership query', async () => {
    const actor = user();
    rememberVerifiedCompanyContext(actor, { user: { id: 7, systemRole: 'STANDARD' }, membership: { companyId: 11 } } as never);
    const prisma = { membership: { findUnique: jest.fn() }, term: { findMany: jest.fn().mockResolvedValue([]) } };
    const service = new TermsMaintenanceService(...booksPersistence(prisma));
    await service.findOptions(actor, { companyId: 999 } as never);
    expect(prisma.term.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ companyId: 11 }) }));
    expect(prisma.membership.findUnique).not.toHaveBeenCalled();
  });
});
