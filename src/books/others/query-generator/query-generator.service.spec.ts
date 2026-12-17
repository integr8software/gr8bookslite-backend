import { BadRequestException } from '@nestjs/common';
import { AppRole } from '../../../common/enums/app-role.enum';
import { QueryGeneratorService } from './query-generator.service';

describe('QueryGeneratorService', () => {
  const user = { id: 7, companyId: 11, role: AppRole.SUPER_ADMIN } as never;
  const dates = { from: '2026-12-01', to: '2026-12-31' };

  function fixture() {
    const db = {
      chartAccount: { findMany: jest.fn().mockResolvedValue([]) },
      journalEntryDetail: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
    };
    const core = { assertCompanyAccess: jest.fn().mockResolvedValue(undefined) };
    const service = new QueryGeneratorService({ persistence: db } as never, core as never);
    return { service, db, core };
  }

  it('rejects an invalid date before querying journal lines', async () => {
    const { service, db } = fixture();
    await expect(service.generate(user, { from: '2026-02-30', to: '2026-12-31' })).rejects.toThrow(BadRequestException);
    expect(db.journalEntryDetail.count).not.toHaveBeenCalled();
  });

  it('applies company, account-group, and date filters to both count and detail queries', async () => {
    const { service, db } = fixture();
    db.chartAccount.findMany.mockResolvedValue([
      { id: 10n, accountGroup: ['Sales'] },
      { id: 20n, accountGroup: ['Purchases'] },
    ]);
    await service.generate(user, { ...dates, accountGroups: ['Sales'], books: ['JV'] });
    expect(db.chartAccount.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { companyId: 11, deletedAt: null } }));
    const expectedWhere = expect.objectContaining({
      companyId: 11,
      accountId: { in: [10n] },
      journalEntryHeader: expect.objectContaining({
        companyId: 11,
        status: 'Posted',
        referenceType: { in: ['JV'] },
        transactionDate: { gte: new Date('2026-12-01T00:00:00.000Z'), lt: new Date('2027-01-01T00:00:00.000Z') },
      }),
    });
    expect(db.journalEntryDetail.count).toHaveBeenCalledWith({ where: expectedWhere });
    expect(db.journalEntryDetail.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expectedWhere }));
  });

  it('enforces the line limit before fetching report details', async () => {
    const { service, db } = fixture();
    db.journalEntryDetail.count.mockResolvedValue(10001);
    await expect(service.generate(user, dates)).rejects.toThrow('Narrow the filters');
    expect(db.journalEntryDetail.findMany).not.toHaveBeenCalled();
  });
});
