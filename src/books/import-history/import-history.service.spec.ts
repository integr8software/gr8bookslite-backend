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

  it('accepts credit and debit type history under the CDM permission', async () => {
    const core = { assertCompanyAccess: jest.fn(), findManyAuditLogs: jest.fn().mockResolvedValue([]) };
    const service = new ImportHistoryService(core as never);
    await expect(service.findAll({ ...user, permissions: ['CDM:view'] } as never, 'credit-debit-type')).resolves.toMatchObject({ uploads: [] });
    await expect(service.findAll(user as never, 'credit-debit-type')).rejects.toBeInstanceOf(ForbiddenException);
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
