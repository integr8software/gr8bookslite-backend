import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ImportHistoryService } from './import-history.service';

const user = { id: 5, companyId: 7, permissions: ['BM:view', 'BM:create'] };

describe('ImportHistoryService', () => {
  it('records the authenticated uploader and completed rows in the active company', async () => {
    const core = {
      assertCompanyAccess: jest.fn(),
      users: jest.fn().mockResolvedValue([{ id: 5, name: 'Ava Smith', email: 'ava@example.com' }]),
      createAuditLog: jest.fn().mockResolvedValue({ id: 42n }),
    };
    const service = new ImportHistoryService(core as never);

    await expect(
      service.record(user as never, 'bank-masterfile', {
        fileName: 'banks.csv',
        mode: 'all-valid',
        attemptedCount: 2,
        records: ['Bank A'],
        failureReason: 'Second row failed',
      }),
    ).resolves.toEqual({ id: '42' });
    expect(core.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          companyId: 7,
          actorUserId: 5,
          action: 'UPLOAD_PARTIAL',
          entityId: 'bank-masterfile',
          metadata: expect.objectContaining({ actorName: 'Ava Smith', actorEmail: 'ava@example.com', records: ['Bank A'] }),
        }),
      }),
    );
  });

  it('returns only the requested company and module history', async () => {
    const core = {
      assertCompanyAccess: jest.fn(),
      findManyAuditLogs: jest.fn().mockResolvedValue([
        {
          id: 42n,
          metadata: { fileName: 'banks.csv', records: ['Bank A'] },
          actorUser: { name: 'Ava Smith', email: 'ava@example.com' },
          createdAt: new Date('2026-11-12T01:00:00.000Z'),
        },
      ]),
    };
    const service = new ImportHistoryService(core as never);

    const result = await service.findAll(user as never, 'bank-masterfile');
    expect(core.findManyAuditLogs).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId: 7, entityType: 'ModuleImport', entityId: 'bank-masterfile' },
      }),
    );
    expect(result.uploads[0]).toMatchObject({ importedCount: 1, actorName: 'Ava Smith', actorEmail: 'ava@example.com' });
  });

  it('rejects unknown modules and missing module permission', async () => {
    const service = new ImportHistoryService({ assertCompanyAccess: jest.fn() } as never);
    await expect(service.findAll(user as never, 'unknown')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.findAll({ ...user, permissions: [] } as never, 'bank-masterfile')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('scopes credit and debit type import history to CDM permissions', async () => {
    const core = {
      assertCompanyAccess: jest.fn(),
      findManyAuditLogs: jest.fn().mockResolvedValue([]),
      users: jest.fn().mockResolvedValue([{ id: 5, name: 'Ava Smith' }]),
      createAuditLog: jest.fn().mockResolvedValue({ id: 42n }),
    };
    const service = new ImportHistoryService(core as never);
    const viewer = { ...user, permissions: ['CDM:view'] };
    await expect(service.findAll(viewer as never, 'credit-debit-types')).resolves.toEqual({ uploads: [] });
    const upload = { fileName: 'memo-types.xlsx', mode: 'all-valid', attemptedCount: 1, records: ['Sales Return'] } as const;
    await expect(service.record(viewer as never, 'credit-debit-types', { ...upload, records: [...upload.records] })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.record({ ...viewer, permissions: ['CDM:create'] } as never, 'credit-debit-types', { ...upload, records: [...upload.records] }),
    ).resolves.toEqual({ id: '42' });
  });

  it('authorizes Funds import history with FUND view and create permissions', async () => {
    const core = {
      assertCompanyAccess: jest.fn(),
      findManyAuditLogs: jest.fn().mockResolvedValue([]),
      users: jest.fn().mockResolvedValue([{ id: 5, name: 'Ava Smith' }]),
      createAuditLog: jest.fn().mockResolvedValue({ id: 42n }),
    };
    const service = new ImportHistoryService(core as never);
    const viewer = { ...user, permissions: ['FUND:view'] };
    const upload = { fileName: 'funds.xlsx', mode: 'all-valid' as const, attemptedCount: 1, records: ['Head Office'] };
    await expect(service.findAll(viewer as never, 'funds')).resolves.toEqual({ uploads: [] });
    await expect(service.record(viewer as never, 'funds', upload)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.record({ ...viewer, permissions: ['FUND:create'] } as never, 'funds', upload)).resolves.toEqual({ id: '42' });
  });

  it('allows an editor to record rows added to an existing material request draft', async () => {
    const core = {
      assertCompanyAccess: jest.fn(),
      users: jest.fn().mockResolvedValue([{ id: 5, name: 'Ava Smith', email: 'ava@example.com' }]),
      createAuditLog: jest.fn().mockResolvedValue({ id: 43n }),
    };
    const service = new ImportHistoryService(core as never);
    await expect(
      service.record({ ...user, permissions: ['MR:update'] } as never, 'material-request', {
        fileName: 'materials.csv',
        mode: 'all-valid',
        attemptedCount: 1,
        records: ['Steel'],
      }),
    ).resolves.toEqual({ id: '43' });
  });

  it('records transaction upload summaries using TU permission', async () => {
    const core = {
      assertCompanyAccess: jest.fn(),
      users: jest.fn().mockResolvedValue([{ id: 5, name: 'Ava Smith', email: 'ava@example.com' }]),
      createAuditLog: jest.fn().mockResolvedValue({ id: 44n }),
    };
    const service = new ImportHistoryService(core as never);
    await expect(
      service.record({ ...user, permissions: ['TU:create'] } as never, 'transaction-uploader', {
        fileName: 'transactions.xlsx',
        mode: 'all-rows',
        attemptedCount: 2,
        records: ['JV: 1001'],
        failureReason: '1 failed',
      }),
    ).resolves.toEqual({ id: '44' });
    expect(core.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'UPLOAD_PARTIAL', entityId: 'transaction-uploader' }),
      }),
    );
    await expect(
      service.record(user as never, 'transaction-uploader', {
        fileName: 'transactions.xlsx',
        mode: 'all-rows',
        attemptedCount: 1,
        records: [],
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
