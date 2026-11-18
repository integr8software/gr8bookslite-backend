import { CashAdvanceSettlementService } from './cash-advance-settlement.service';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { AccessScopeLevel } from '#gr8neo/prisma/core';
import { AppRole } from '../../../common/enums/app-role.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';

const user = {
  id: 1,
  companyId: 7,
  role: AppRole.USER,
  permissions: ['CA:view', 'CV:view', 'DV:view', 'JV:view', 'AR:view', 'CR:view', 'OR:view'],
} as AuthUser;
function setup() {
  const prisma = {
    cashAdvance: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockImplementation(({ where }) => Promise.resolve({ id: where.id, transactionNo: `CA-${where.id}`, branchUnitId: 4 })),
    },
    cashAdvanceSettlementDocument: { findUnique: jest.fn().mockResolvedValue(null) },
    cashVoucher: { findMany: jest.fn().mockResolvedValue([]) },
    disbursementVoucher: { findMany: jest.fn().mockResolvedValue([]) },
    journalVoucher: { findFirst: jest.fn().mockResolvedValue(null) },
  };
  const core = { assertCompanyAccess: jest.fn() };
  return {
    prisma,
    core,
    service: new CashAdvanceSettlementService({ persistence: prisma } as unknown as BooksPrismaService, core as unknown as CoreLookupService, {} as never),
  };
}

describe('Cash Advance process sources', () => {
  it('returns every owning CA and distinguishes releases from reimbursements', async () => {
    const { service, prisma } = setup();
    prisma.cashAdvance.findMany.mockResolvedValue([
      { id: 19n, settlementDocuments: [] },
      { id: 20n, settlementDocuments: [{ purpose: 'REIMBURSEMENT' }] },
    ] as never);
    expect(await service.findProcessSources(user, 'DV', '6')).toEqual({
      sources: [
        { id: '19', no: 'CA-19', role: 'ADVANCE_RELEASE' },
        { id: '20', no: 'CA-20', role: 'REIMBURSEMENT' },
      ],
    });
    expect(prisma.cashAdvance.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ companyId: 7, deletedAt: null }) }));
  });

  it('resolves all combined JV releases and deduplicates the owning CAs', async () => {
    const { service, prisma } = setup();
    prisma.journalVoucher.findFirst.mockResolvedValue({ cvId: 6n, dvId: 7n, branchUnitId: 4, details: [] });
    prisma.cashVoucher.findMany.mockResolvedValue([{ id: 6n }] as never);
    prisma.disbursementVoucher.findMany.mockResolvedValue([{ id: 7n }] as never);
    prisma.cashAdvance.findMany.mockResolvedValueOnce([{ id: 19n, settlementDocuments: [] }] as never).mockResolvedValueOnce([
      { id: 19n, settlementDocuments: [] },
      { id: 20n, settlementDocuments: [] },
    ] as never);
    expect(await service.findProcessSources(user, 'JV', '3')).toEqual({
      sources: [
        { id: '19', no: 'CA-19', role: 'LIQUIDATION' },
        { id: '20', no: 'CA-20', role: 'LIQUIDATION' },
      ],
    });
    expect(prisma.cashVoucher.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ companyId: 7, branchUnitId: 4 }) }));
  });

  it('keeps legacy JV detail voucher numbers scoped to the original branch', async () => {
    const { service, prisma } = setup();
    prisma.journalVoucher.findFirst.mockResolvedValue({
      cvId: null,
      dvId: null,
      branchUnitId: 4,
      details: [{ id: 1n, lineNumber: 1, source: 'CV', voucherNo: 'CUSTOM-RELEASE', date: null }],
    });
    await service.findProcessSources(user, 'JV', '3');
    expect(prisma.cashVoucher.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ companyId: 7, branchUnitId: 4, OR: [{ transactionNo: { in: ['CUSTOM-RELEASE'] } }] }) }),
    );
  });

  it.each(['AR', 'CR', 'OR'] as const)('returns a refund role for %s and hides foreign-company links', async (type) => {
    const { service, prisma } = setup();
    prisma.cashAdvanceSettlementDocument.findUnique.mockResolvedValue({ companyId: 7, cashAdvanceId: 19n, purpose: 'REFUND' });
    expect(await service.findProcessSources(user, type, '9')).toEqual({ sources: [{ id: '19', no: 'CA-19', role: 'REFUND' }] });
    prisma.cashAdvanceSettlementDocument.findUnique.mockResolvedValue({ companyId: 8, cashAdvanceId: 19n, purpose: 'REFUND' });
    expect(await service.findProcessSources(user, type, '9')).toEqual({ sources: [] });
  });

  it('omits inaccessible CA branches and rejects missing module permission', async () => {
    const { service, prisma } = setup();
    prisma.cashAdvance.findMany.mockResolvedValue([{ id: 19n, settlementDocuments: [] }] as never);
    expect(
      await service.findProcessSources({ ...user, accessScope: AccessScopeLevel.BRANCH, userModules: { byBranch: [] } } as unknown as AuthUser, 'DV', '6'),
    ).toEqual({ sources: [] });
    await expect(service.findProcessSources({ ...user, permissions: ['CA:view'] }, 'DV', '6')).rejects.toThrow('permission');
  });

  it('returns an empty list for ordinary vouchers', async () => {
    const { service } = setup();
    expect(await service.findProcessSources(user, 'DV', '6')).toEqual({ sources: [] });
  });
});
