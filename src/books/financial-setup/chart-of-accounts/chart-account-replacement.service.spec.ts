import { ConflictException, Logger } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import { AppRole } from '../../../common/enums/app-role.enum';
import { ChartAccountReplacementService, setupSources } from './chart-account-replacement.service';

describe('ChartAccountReplacementService', () => {
  const user = { id: 7, companyId: 11, role: AppRole.SUPER_ADMIN } as never;
  const statement = (query: unknown): string => {
    if (typeof query === 'string') return query;
    if (query && typeof query === 'object' && 'sql' in query && typeof query.sql === 'string') return query.sql;
    if (Array.isArray(query)) return query.join('?');
    return '';
  };
  function fixture() {
    let nextId = 100n;
    const calls: string[] = [];
    const tx = {
      $executeRaw: jest.fn(async (query: unknown) => {
        const sql = statement(query);
        calls.push(sql);
        return sql.startsWith('DELETE FROM chart_accounts') ? 0 : 1;
      }),
      $queryRaw: jest.fn(async (query: unknown): Promise<unknown[]> => {
        const sql = statement(query);
        if (sql.includes('FROM pg_constraint')) return [];
        if (sql.includes('SELECT EXISTS')) return [{ exists: false }];
        return [];
      }),
      chartAccount: {
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn(async () => ({ id: nextId++ })),
      },
      chartAccountReplacementBackup: {
        findFirst: jest.fn(),
        update: jest.fn(),
      },
    };
    const persistence = {
      $queryRaw: jest.fn().mockResolvedValue([{ ready: true }]),
      $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const core = { assertCompanyAccess: jest.fn().mockResolvedValue(undefined) };
    const service = new ChartAccountReplacementService({ persistence } as never, core as never);
    return { service, tx, persistence, calls };
  }

  it('uses physical setup columns defined by the Books Prisma schema', () => {
    for (const source of setupSources) {
      // Every table must exist: default_accounts was dropped (2026-12-14) but stayed listed, which failed every replace at the restore point.
      const model = Prisma.dmmf.datamodel.models.find((entry) => entry.dbName === source.table);
      expect(model).toBeDefined();
      const columns = new Set(model?.fields.filter((field) => field.kind === 'scalar').map((field) => field.dbName ?? field.name));
      for (const column of ['id', 'company_id', ...source.columns]) expect(columns.has(column)).toBe(true);
    }
  });

  it('handles every account link that Accounting Setup Finish creates', () => {
    const handled = new Set(setupSources.flatMap((source) => source.columns.map((column) => `${source.table}.${column}`)));
    for (const link of [
      'disbursement_types.expense_coa_id',
      'collection_types.revenue_coa_id',
      'services_maintenance.revenue_coa_id',
      'services_maintenance.expense_coa_id',
      'credit_debit_types.default_coa_id',
      'cash_advance_types.advance_account_id',
      'discounts.chart_account_id',
      'item_categories.inventory_account_id',
    ])
      expect(handled.has(link)).toBe(true);
  });

  it('backs up and replaces the chart using uploaded account codes', async () => {
    const { service, tx, calls } = fixture();
    const result = await service.replace(user, {
      rows: [
        {
          accountTitle: 'Equity',
          accountCode: '3000000',
          accountLevel: 'MAJOR',
          parentRowIndex: null,
          accountType: 'EQUITY',
          accountNature: 'CREDIT',
          statementSection: 'Balance Sheet',
          status: 'ACTIVE',
          isPostingAccount: false,
          showTotal: true,
        },
        {
          accountTitle: 'Capital Stock',
          accountCode: '3100000',
          accountLevel: 'SPECIFIC',
          parentRowIndex: 0,
          accountType: 'EQUITY',
          accountNature: 'CREDIT',
          statementSection: 'Balance Sheet',
          status: 'INACTIVE',
          isPostingAccount: true,
          showTotal: true,
        },
      ],
    } as never);
    expect(result.importedCount).toBe(2);
    // An inactive uploaded account stays listed as Inactive; it is never soft-deleted.
    expect(tx.chartAccount.create).toHaveBeenNthCalledWith(2, expect.objectContaining({ data: expect.not.objectContaining({ deletedAt: expect.anything() }) }));
    expect(tx.chartAccount.create).toHaveBeenNthCalledWith(2, expect.objectContaining({ data: expect.objectContaining({ status: 'INACTIVE' }) }));
    expect(tx.$executeRaw).toHaveBeenCalledWith(['SELECT pg_advisory_xact_lock(42017::int, ', '::int)'], 11);
    expect(calls.some((sql) => sql.startsWith('INSERT INTO chart_account_replacement_backups'))).toBe(true);
    expect(calls.find((sql) => sql.startsWith('INSERT INTO chart_account_replacement_backups'))).toContain('t."cash_over_short_account_id"');
    expect(calls.some((sql) => sql.includes('cash_over_account_id'))).toBe(false);
    expect(calls.some((sql) => sql.startsWith('DELETE FROM chart_accounts'))).toBe(true);
    expect(tx.chartAccount.create).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ data: expect.objectContaining({ accountCode: '3000000', accountLevel: 'MAJOR' }) }),
    );
    expect(tx.chartAccount.create).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ data: expect.objectContaining({ accountCode: '3100000', parentAccountId: 100n }) }),
    );
  });

  it('blocks replacement before backup or deletion when transactions reference the old chart', async () => {
    const { service, tx, calls } = fixture();
    tx.$queryRaw.mockImplementation(async (query: unknown) => {
      const sql = statement(query);
      if (sql.includes('FROM pg_constraint')) return [{ tableName: 'journal_entry_details', columnName: 'account_id' }];
      if (sql.includes('SELECT EXISTS')) return [{ exists: true }];
      return [];
    });
    await expect(service.replace(user, { rows: [{ accountTitle: 'Equity', accountLevel: 'MAJOR' }] } as never)).rejects.toThrow(ConflictException);
    expect(calls.filter((sql) => /^(INSERT|UPDATE|DELETE)\b/.test(sql))).toEqual([]);
    expect(tx.chartAccount.create).not.toHaveBeenCalled();
  });

  it('rolls back when an uploaded row has no account code', async () => {
    const { service, tx } = fixture();
    await expect(service.replace(user, { rows: [{ accountTitle: 'Equity', accountCode: '' }] } as never)).rejects.toThrow('needs an Account Code');
    expect(tx.chartAccount.create).not.toHaveBeenCalled();
  });

  it('reports missing replacement storage before changing any chart rows', async () => {
    const { service, tx, calls, persistence } = fixture();
    persistence.$queryRaw.mockResolvedValue([{ ready: false }]);
    await expect(service.replace(user, { rows: [] })).rejects.toThrow('Apply the latest Books database migrations');
    expect(persistence.$transaction).not.toHaveBeenCalled();
    expect(tx.chartAccount.create).not.toHaveBeenCalled();
    expect(calls.filter((sql) => /^(INSERT|UPDATE|DELETE)\b/.test(sql))).toEqual([]);
  });

  it('identifies the failed database stage without changing chart rows', async () => {
    const { service, tx, calls } = fixture();
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    tx.$queryRaw.mockRejectedValueOnce(new Error('missing physical column'));
    try {
      await expect(service.replace(user, { rows: [] })).rejects.toThrow('Chart replacement failed while checking linked records. No accounts were changed.');
    } finally {
      log.mockRestore();
    }
    expect(calls.filter((sql) => /^(INSERT|UPDATE|DELETE)\b/.test(sql))).toEqual([]);
  });

  it('restores the saved chart and linked setup snapshot in one transaction', async () => {
    const { service, tx, calls, persistence } = fixture();
    const id = '215eedb7-bf5b-49cb-9062-b96ae75d1178';
    tx.chartAccountReplacementBackup.findFirst.mockResolvedValue({ id, companyId: 11, restoredAt: null });
    await expect(service.restore(user, id)).resolves.toEqual({ restored: true });
    expect(calls.some((sql) => sql.includes('INSERT INTO chart_accounts SELECT * FROM jsonb_populate_recordset'))).toBe(true);
    expect(calls.some((sql) => sql.includes('INSERT INTO "bank_accounts" SELECT * FROM jsonb_populate_recordset'))).toBe(true);
    expect(calls.some((sql) => sql.includes('UPDATE "parties" t SET'))).toBe(true);
    expect(tx.chartAccountReplacementBackup.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id } }));
    expect(persistence.$transaction).toHaveBeenCalledTimes(1);
  });
});
