import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ChartAccountLevel, Prisma } from '#gr8neo/prisma/books';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { ReplaceChartAccountsDto } from './dto/replace-chart-accounts.dto';
import { assertCanCreateAccountLevel } from './utils/chart-account-code.util';

type SetupSource = { table: string; columns: string[]; remove: boolean };
export const setupSources: SetupSource[] = [
  { table: 'company_account_mappings', columns: ['chart_account_id'], remove: true },
  { table: 'bank_accounts', columns: ['coa_id'], remove: true },
  { table: 'services_maintenance', columns: ['revenue_coa_id', 'expense_coa_id'], remove: true },
  { table: 'discounts', columns: ['chart_account_id'], remove: true },
  { table: 'funds', columns: ['fund_account_id', 'cash_short_account_id', 'cash_over_short_account_id'], remove: true },
  {
    table: 'parties',
    columns: [
      'default_receivable_account_id',
      'customer_advance_account_id',
      'default_payable_account_id',
      'vendor_advance_account_id',
      'default_bank_account_id',
    ],
    remove: false,
  },
  { table: 'cash_advance_types', columns: ['advance_account_id'], remove: false },
  // Accounting Setup Finish creates these types on the chart; they are kept and their account is cleared (user decision 2026-12-18).
  { table: 'disbursement_types', columns: ['expense_coa_id'], remove: false },
  { table: 'collection_types', columns: ['revenue_coa_id'], remove: false },
  { table: 'credit_debit_types', columns: ['default_coa_id'], remove: false },
  { table: 'item_categories', columns: ['inventory_account_id', 'sales_account_id', 'cost_of_sales_account_id', 'expense_account_id'], remove: false },
];
const replacementSources = setupSources.filter((source) => source.remove);
const nullableSources = setupSources.filter((source) => !source.remove);
const quote = (identifier: string) => `"${identifier.replaceAll('"', '""')}"`;
const identifier = (name: string) => Prisma.raw(quote(name));
const oldAccountsFor = (companyId: number) => Prisma.sql`SELECT id FROM "chart_accounts" WHERE company_id = ${companyId}`;
const whereFor = (source: SetupSource, companyId: number): Prisma.Sql => {
  const references = source.columns
    .filter((column) => column !== 'default_bank_account_id')
    .map((column) => Prisma.sql`t.${identifier(column)} IN (${oldAccountsFor(companyId)})`);
  if (source.table === 'parties') {
    references.push(Prisma.sql`t."default_bank_account_id" IN (SELECT id FROM "bank_accounts" WHERE coa_id IN (${oldAccountsFor(companyId)}))`);
  }
  return Prisma.sql`t.company_id = ${companyId} AND (${Prisma.join(references, ' OR ')})`;
};

@Injectable()
export class ChartAccountReplacementService {
  private readonly logger = new Logger(ChartAccountReplacementService.name);

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  private async authorize(user: AuthUser, action: PermissionAction) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'COA', action, 'You do not have permission to replace the chart of accounts.');
    return companyId;
  }

  async latest(user: AuthUser) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    await this.assertBackupTableReady();
    const backup = await this.prismaProvider.persistence.chartAccountReplacementBackup.findFirst({
      where: { companyId, restoredAt: null },
      orderBy: { createdAt: 'desc' },
      select: { id: true, createdAt: true },
    });
    return { backup: backup ? { id: backup.id, createdAt: backup.createdAt.toISOString() } : null };
  }

  async replace(user: AuthUser, dto: ReplaceChartAccountsDto) {
    const companyId = await this.authorize(user, PermissionAction.CREATE);
    ensureModuleAction(user, companyId, 'COA', PermissionAction.UPDATE, 'You do not have permission to replace the chart of accounts.');
    await this.assertBackupTableReady();
    const backupId = randomUUID();
    let step = 'locking the chart';
    try {
      const count = await this.prismaProvider.persistence.$transaction(
        async (tx) => {
          await this.lockCompany(tx, companyId);
          step = 'checking linked records';
          await this.assertNoExternalReferences(
            tx,
            'chart_accounts',
            Prisma.sql`t.company_id = ${companyId}`,
            new Set(
              setupSources
                .flatMap((source) => source.columns.map((column) => `${source.table}.${column}`))
                .filter((entry) => entry !== 'parties.default_bank_account_id'),
            ),
          );
          for (const source of replacementSources) {
            const allowed = source.table === 'bank_accounts' ? new Set(['parties.default_bank_account_id']) : new Set<string>();
            await this.assertNoExternalReferences(tx, source.table, whereFor(source, companyId), allowed);
          }
          step = 'saving the restore point';
          await this.snapshot(tx, backupId, companyId, user.id);
          step = 'clearing linked setup references';
          for (const source of nullableSources) {
            const assignments = Prisma.join(source.columns.map((column) => Prisma.sql`${identifier(column)} = NULL`));
            await tx.$executeRaw(Prisma.sql`UPDATE ${identifier(source.table)} t SET ${assignments} WHERE ${whereFor(source, companyId)}`);
          }
          step = 'removing linked setup records';
          for (const source of replacementSources) {
            await tx.$executeRaw(Prisma.sql`DELETE FROM ${identifier(source.table)} t WHERE ${whereFor(source, companyId)}`);
          }
          step = 'removing the previous chart';
          await this.deleteChart(tx, companyId);
          step = 'creating the uploaded chart';
          const created: { id: bigint; level: ChartAccountLevel; parentId: bigint | null; type: string; name: string }[] = [];
          const importedCodes = new Set<string>();
          for (const [index, row] of dto.rows.entries()) {
            const parent = row.parentRowIndex === null || row.parentRowIndex === undefined ? null : created[row.parentRowIndex];
            if (row.parentRowIndex !== null && row.parentRowIndex !== undefined && (row.parentRowIndex >= index || !parent))
              throw new BadRequestException(`Row ${index + 1} has an invalid parent row.`);
            if (!row.accountTitle.trim()) throw new BadRequestException(`Row ${index + 1} needs an account title.`);
            const code = row.accountCode?.trim();
            if (!code || code.length > 20) throw new BadRequestException(`Row ${index + 1} needs an Account Code of 20 characters or less.`);
            if (importedCodes.has(code.toLowerCase())) throw new BadRequestException(`Row ${index + 1} duplicates Account Code ${code} in the upload.`);
            if (parent && parent.type !== row.accountType) throw new BadRequestException(`Row ${index + 1} must have the same account type as its parent.`);
            assertCanCreateAccountLevel(parent?.level ?? null, row.accountLevel);
            if (created.some((account) => account.parentId === (parent?.id ?? null) && account.name.toLowerCase() === row.accountTitle.trim().toLowerCase()))
              throw new BadRequestException(`Row ${index + 1} duplicates an account title under its parent.`);
            const account = await tx.chartAccount.create({
              data: {
                companyId,
                parentAccountId: parent?.id ?? null,
                accountCode: code,
                accountTitle: row.accountTitle.trim(),
                accountLevel: row.accountLevel,
                accountType: row.accountType,
                accountNature: row.accountNature,
                statementSection: row.statementSection.trim(),
                reportAlias: row.reportAlias?.trim() || null,
                description: row.description?.trim() || null,
                isPostingAccount: row.isPostingAccount,
                showTotal: row.showTotal,
                // Inactive is a status, never a soft delete: deletedAt hid inactive uploaded rows from every list (QA 2026-12-18).
                status: row.status,
                whoCreated: String(user.id),
              },
            });
            importedCodes.add(code.toLowerCase());
            created.push({ id: account.id, level: row.accountLevel, parentId: parent?.id ?? null, type: row.accountType, name: row.accountTitle.trim() });
          }
          step = 'saving replacement details';
          await tx.$executeRaw(
            Prisma.sql`UPDATE chart_account_replacement_backups SET replacement_ids = ${JSON.stringify(created.map((account) => account.id.toString()))}::jsonb WHERE id = ${backupId}::uuid`,
          );
          return created.length;
        },
        { maxWait: 10000, timeout: 120000 },
      );
      return { backupId, importedCount: count };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`Chart replacement failed while ${step} for company ${companyId}.`, error instanceof Error ? error.stack : String(error));
      throw new InternalServerErrorException(`Chart replacement failed while ${step}. No accounts were changed.`);
    }
  }

  async restore(user: AuthUser, backupId: string) {
    const companyId = await this.authorize(user, PermissionAction.UPDATE);
    await this.assertBackupTableReady();
    return this.prismaProvider.persistence.$transaction(
      async (tx) => {
        await this.lockCompany(tx, companyId);
        const backup = await tx.chartAccountReplacementBackup.findFirst({ where: { id: backupId, companyId, restoredAt: null } });
        if (!backup) throw new NotFoundException('Chart replacement backup not found.');
        const latest = await tx.chartAccountReplacementBackup.findFirst({
          where: { companyId, restoredAt: null },
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        });
        if (latest?.id !== backupId) throw new ConflictException('Restore the latest chart replacement first.');
        const extra = await tx.$queryRaw<{ exists: boolean }[]>(
          Prisma.sql`SELECT EXISTS(SELECT 1 FROM chart_accounts WHERE company_id = ${companyId} AND NOT (id::text IN (SELECT jsonb_array_elements_text(replacement_ids) FROM chart_account_replacement_backups WHERE id = ${backupId}::uuid))) AS exists`,
        );
        if (extra[0]?.exists) throw new ConflictException('New accounts were added after this import. Remove or resolve them before restoring.');
        await this.assertNoExternalReferences(tx, 'chart_accounts', Prisma.sql`t.company_id = ${companyId}`, new Set());
        await this.deleteChart(tx, companyId);
        for (const level of [ChartAccountLevel.MAJOR, ChartAccountLevel.SUB1, ChartAccountLevel.SUB2, ChartAccountLevel.SUB3, ChartAccountLevel.SPECIFIC]) {
          await tx.$executeRaw(
            Prisma.sql`INSERT INTO chart_accounts SELECT * FROM jsonb_populate_recordset(NULL::chart_accounts, (SELECT snapshot->'chart_accounts' FROM chart_account_replacement_backups WHERE id = ${backupId}::uuid)) AS old WHERE old.account_level::text = ${level}`,
          );
        }
        for (const source of replacementSources) {
          await tx.$executeRaw(
            Prisma.sql`INSERT INTO ${identifier(source.table)} SELECT * FROM jsonb_populate_recordset(NULL::${identifier(source.table)}, (SELECT snapshot->${source.table} FROM chart_account_replacement_backups WHERE id = ${backupId}::uuid))`,
          );
        }
        for (const source of nullableSources) {
          const assignments = Prisma.join(source.columns.map((column) => Prisma.sql`${identifier(column)} = (old.value->>${column})::bigint`));
          await tx.$executeRaw(
            Prisma.sql`UPDATE ${identifier(source.table)} t SET ${assignments} FROM jsonb_array_elements((SELECT snapshot->${source.table} FROM chart_account_replacement_backups WHERE id = ${backupId}::uuid)) old(value) WHERE t.id = (old.value->>'id')::bigint`,
          );
        }
        await tx.chartAccountReplacementBackup.update({ where: { id: backupId }, data: { restoredAt: new Date(), restoredByUserId: user.id } });
        return { restored: true };
      },
      { maxWait: 10000, timeout: 120000 },
    );
  }

  private async lockCompany(tx: Prisma.TransactionClient, companyId: number) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(42017::int, ${companyId}::int)`;
  }

  private async assertBackupTableReady() {
    const result = await this.prismaProvider.persistence.$queryRaw<{ ready: boolean }[]>`
      SELECT to_regclass('public.chart_account_replacement_backups') IS NOT NULL AS ready
    `;
    if (!result[0]?.ready) {
      throw new ServiceUnavailableException('Chart replacement storage is not ready. Apply the latest Books database migrations and retry.');
    }
  }

  private async snapshot(tx: Prisma.TransactionClient, id: string, companyId: number, userId: number) {
    const sections = [
      Prisma.sql`'chart_accounts', (SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.id), '[]'::jsonb) FROM chart_accounts t WHERE t.company_id = ${companyId})`,
      ...setupSources.map(
        (source) =>
          Prisma.sql`${source.table}, (SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.id), '[]'::jsonb) FROM ${identifier(source.table)} t WHERE ${whereFor(source, companyId)})`,
      ),
    ];
    await tx.$executeRaw(
      Prisma.sql`INSERT INTO chart_account_replacement_backups (id, company_id, snapshot, created_by_user_id) VALUES (${id}::uuid, ${companyId}, jsonb_build_object(${Prisma.join(sections)}), ${userId})`,
    );
  }

  private async deleteChart(tx: Prisma.TransactionClient, companyId: number) {
    for (;;) {
      const removed = await tx.$executeRaw(
        Prisma.sql`DELETE FROM chart_accounts a WHERE a.company_id = ${companyId} AND NOT EXISTS (SELECT 1 FROM chart_accounts child WHERE child.parent_account_id = a.id)`,
      );
      if (!removed) break;
    }
    const remaining = await tx.chartAccount.count({ where: { companyId } });
    if (remaining) throw new ConflictException('Could not remove the previous chart hierarchy.');
  }

  private async assertNoExternalReferences(tx: Prisma.TransactionClient, table: string, affectedWhere: Prisma.Sql, allowed: Set<string>) {
    const keys = await tx.$queryRaw<{ tableName: string; columnName: string }[]>(
      Prisma.sql`SELECT source.relname AS "tableName", field.attname AS "columnName" FROM pg_constraint fk JOIN pg_class source ON source.oid = fk.conrelid JOIN pg_attribute field ON field.attrelid = fk.conrelid AND field.attnum = fk.conkey[1] WHERE fk.contype = 'f' AND fk.confrelid = ${table}::regclass`,
    );
    for (const key of keys) {
      if (key.tableName === 'chart_accounts' || allowed.has(`${key.tableName}.${key.columnName}`)) continue;
      const rows = await tx.$queryRaw<{ exists: boolean }[]>(
        Prisma.sql`SELECT EXISTS(SELECT 1 FROM ${identifier(key.tableName)} ref WHERE ref.${identifier(key.columnName)} IN (SELECT t.id FROM ${identifier(table)} t WHERE ${affectedWhere})) AS exists`,
      );
      if (rows[0]?.exists) throw new ConflictException(`Chart replacement is blocked by linked ${key.tableName} records. No accounts were changed.`);
    }
  }
}
