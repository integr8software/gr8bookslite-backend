import { BadRequestException, HttpException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ChartAccountStatus, DefaultAccountTemplateType, Prisma, ServiceAccountSetupMode, ServiceMaintenanceType } from '#gr8neo/prisma/books';
import { CoreLookupService } from '../../core/access/core-lookup.service';
import { PermissionAction } from '../../common/enums/permission-action.enum';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../common/utils/module-access.util';
import { canAccessModuleAction, ensureModuleAction } from '../../common/utils/module-permissions.util';
import { BooksPrismaService } from '../../prisma/books-prisma.service';
import { AccountDefaultsService } from '../financial-setup/account-defaults/account-defaults.service';
import { getStandardChartSeedAccounts } from '../financial-setup/chart-of-accounts/seed/chart-of-accounts.seed';
import { StandardDefaultAccountMappings } from '../financial-setup/chart-of-accounts/seed/chart-of-accounts-system-groups.seed';
import { ChartOfAccountsSettingsService } from '../financial-setup/chart-of-accounts/settings/chart-of-accounts-settings.service';
import { validateAccountCode } from '../financial-setup/chart-of-accounts/utils/chart-account-code.util';
import { CollectionTypesModuleCode, CollectionTypesService } from '../financial-setup/collection-types/collection-types.service';
import { DisbursementTypesModuleCode, DisbursementTypesService } from '../financial-setup/disbursement-types/disbursement-types.service';
import { ServicesService } from '../financial-setup/services/services.service';
import { ModuleSettingsService } from '../system-administration/module-settings/module-settings.service';
import type {
  AccountingSetupPath,
  AccountingSetupStatus,
  AnalyzeSetupRecordsDto,
  AnalyzeWorkbookDto,
  CompleteAccountingSetupDto,
  ImportChartOfAccountsDto,
  PreviewChartWorkbookDto,
  SaveAccountingSetupDraftDto,
} from './dto/accounting-setup.dto';
import {
  AccountingSetupAiPrompt,
  recommendByGroupTags,
  recordsFromRows,
  sanitizeAiRecommendations,
  sanitizeAiRecords,
  SetupRecordsAiPrompt,
  UploadedRecordLimit,
  type SetupAccount,
  type SetupRecommendations,
} from './utils/accounting-setup-recommendations.util';
import { validateChartAccountImport, type ValidChartAccountImportRow } from './utils/chart-account-import.util';
import { addMissingSubGroups, transformChartWorkbookRows } from './utils/chart-workbook-transform.util';
import {
  mapWorkbookByHeaders,
  sanitizeWorkbookMapping,
  workbookFieldCatalog,
  WorkbookMappingAiPrompt,
  type WorkbookAnalysis,
  type WorkbookSheetSample,
} from './utils/workbook-mapping.util';
import { seedCompanyCreditDebitTypesDefaults } from '../financial-setup/credit-debit-types/seed/credit-debit-types.seed';
import {
  AdvancesToEmployeesDisbursementType,
  assignDefaultEmployeePayable,
  getStandardRecordGroupNames,
  seedCompanyStandardChart,
  seedStandardRecordGroups,
  toStandardRecordExclusions,
} from './utils/standard-accounting.seed';

const ChartOfAccountsModuleCode = 'COA';
/** Module Settings layer that marks setup open until Finish: { inProgress, path }. Companies without it finished before this flag existed. */
const AccountingSetupSettingsModuleCode = 'ACCOUNTING_SETUP';
/** Largest wizard draft kept, under the 5 MB body limit of the accounting-setup routes (app.setup.ts). */
const DraftByteLimit = 4 * 1024 * 1024;
const GeminiModel = 'gemini-2.5-flash';
// Seeding or importing a whole chart takes longer than a single maintenance save.
const SetupTransactionOptions = { maxWait: 10_000, timeout: 120_000 };
/** Longest cell text taken from an uploaded workbook. */
const CellTextLimit = 300;
const cellText = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value).trim().slice(0, CellTextLimit) : '';

@Injectable()
export class AccountingSetupService {
  private readonly logger = new Logger(AccountingSetupService.name);

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly accountDefaults: AccountDefaultsService,
    private readonly disbursementTypes: DisbursementTypesService,
    private readonly collectionTypes: CollectionTypesService,
    private readonly services: ServicesService,
    private readonly config: ConfigService,
    private readonly chartSettings: ChartOfAccountsSettingsService,
    private readonly moduleSettings: ModuleSettingsService,
  ) {}

  private get prisma() {
    return this.prismaProvider.persistence;
  }

  async getStatus(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    return this.findStatus(user, companyId);
  }

  async useStandardChart(user: AuthUser) {
    const companyId = await this.authorize(user);
    await this.assertChartIsEmpty(companyId);
    // Decision 2026-12-12: Module Settings owns the code format; Accounting Setup only checks against it.
    const settings = await this.chartSettings.getSettings(companyId);
    if (settings.codeMode === 'STRUCTURED') {
      for (const account of getStandardChartSeedAccounts()) {
        const reason = validateAccountCode({
          code: account.accountCode,
          accountLevel: account.accountLevel,
          accountType: account.accountType,
          parentCode: account.parentAccountCode ?? null,
          settings,
        });
        if (reason) {
          throw new BadRequestException(
            `The standard chart does not fit the Chart of Accounts code format in Module Settings, for example ${account.accountCode}: ${reason}`,
          );
        }
      }
    }
    // Open setup before seeding: a chart with every role mapped and no flag would count as finished.
    await this.openSetup(user, companyId, 'STANDARD');
    // Records are seeded at Finish, for the groups the user keeps on the review step.
    await this.prisma.$transaction((tx) => seedCompanyStandardChart(tx, companyId), SetupTransactionOptions);
    return this.findStatus(user, companyId);
  }

  /** Default record groups the standard chart can seed, with the names each creates. */
  async getStandardRecordGroups(user: AuthUser) {
    await this.authorize(user);
    return getStandardRecordGroupNames();
  }

  async importChart(user: AuthUser, dto: ImportChartOfAccountsDto) {
    const companyId = await this.authorize(user);
    await this.assertChartIsEmpty(companyId);
    const { accounts, failures } = validateChartAccountImport(dto.rows);

    if (failures.length > 0) {
      return { importedCount: 0, failures };
    }

    const formatFailures = await this.findCodeFormatFailures(companyId, accounts);
    if (formatFailures.length > 0) {
      return { importedCount: 0, failures: formatFailures };
    }

    // Open setup before saving: a chart with no flag would count as finished once its roles are set.
    await this.openSetup(user, companyId, 'OWN');
    await this.prisma.$transaction(async (tx) => {
      const idByCode = new Map<string, bigint>();
      const depths = [...new Set(accounts.map((account) => account.depth))];

      // Parents first, one depth at a time, so each child can point at its saved parent.
      for (const depth of depths) {
        const created = await tx.chartAccount.createManyAndReturn({
          data: accounts
            .filter((account) => account.depth === depth)
            .map((account) => ({
              companyId,
              parentAccountId: account.parentAccountCode ? idByCode.get(account.parentAccountCode)! : null,
              accountCode: account.accountCode,
              accountTitle: account.accountTitle,
              accountLevel: account.accountLevel,
              accountType: account.accountType,
              accountNature: account.accountNature,
              statementSection: account.statementSection,
              isPostingAccount: account.isPostingAccount,
              contraAccount: account.contraAccount,
              showTotal: account.showTotal,
              status: account.status,
              whoCreated: String(user.id),
            })),
          select: { id: true, accountCode: true },
        });
        created.forEach((account) => idByCode.set(account.accountCode, account.id));
      }
    }, SetupTransactionOptions);

    return { importedCount: accounts.length, failures: [] };
  }

  /** Reads which sheets of an uploaded workbook hold a chart, bank accounts, parties or records, and how their columns map to ours. */
  async analyzeWorkbook(user: AuthUser, dto: AnalyzeWorkbookDto): Promise<WorkbookAnalysis> {
    await this.authorize(user);
    const samples: WorkbookSheetSample[] = dto.sheets.map((sheet) => ({
      name: sheet.name,
      headers: sheet.headers,
      sampleRows: (Array.isArray(sheet.sampleRows) ? sheet.sampleRows : [])
        .slice(0, 5)
        .map((row) => (Array.isArray(row) ? row.slice(0, 100).map(cellText) : [])),
      distinctValues: Object.fromEntries(
        sheet.headers.map((header) => {
          const values = sheet.distinctValues?.[header];
          return [header, (Array.isArray(values) ? values : []).slice(0, 25).map(cellText)];
        }),
      ),
    }));

    try {
      const answer = await this.askGemini(WorkbookMappingAiPrompt, { sheets: samples, fields: workbookFieldCatalog() });
      if (answer) return { source: 'AI', sheets: sanitizeWorkbookMapping(answer, samples) };
    } catch (error) {
      this.logger.warn(`Accounting setup workbook mapping by AI failed; matching headers instead. ${(error as Error).message}`);
    }
    return { source: 'HEADERS', sheets: mapWorkbookByHeaders(samples) };
  }

  /** Turns a chart sheet into accounts with the mapping and checks them. Saves nothing. */
  async previewChart(user: AuthUser, dto: PreviewChartWorkbookDto) {
    const companyId = await this.authorize(user);
    const transformed = transformChartWorkbookRows(
      dto.rows.map((row) => ({
        rowNumber: row.rowNumber,
        cells: Object.fromEntries(Object.entries(row.cells ?? {}).map(([header, value]) => [header, cellText(value)])),
      })),
      { columns: dto.mapping.columns ?? {}, values: dto.mapping.values ?? {} },
    );
    const { rows, addedRowNumbers } = addMissingSubGroups(transformed, dto.groups);
    const { accounts, failures } = validateChartAccountImport(rows);
    const formatFailures = failures.length > 0 ? [] : await this.findCodeFormatFailures(companyId, accounts);
    return { rows, addedRowNumbers, failures: [...failures, ...formatFailures] };
  }

  /** Sorts the company's own record list into disbursement types, collection types and services on its chart's accounts. */
  async analyzeRecords(user: AuthUser, dto: AnalyzeSetupRecordsDto) {
    const companyId = await this.authorize(user);
    const accounts = await this.findSetupAccounts(companyId);
    const rows = dto.rows.slice(0, UploadedRecordLimit).map((row) => (Array.isArray(row) ? row.slice(0, 100).map(cellText) : []));

    try {
      const answer = await this.askGemini(SetupRecordsAiPrompt, {
        accounts: accounts
          .filter((account) => account.isPostingAccount)
          .map((account) => ({ id: account.id.toString(), code: account.accountCode, title: account.accountTitle, type: account.accountType })),
        headers: dto.headers,
        rows,
      });
      if (answer) return sanitizeAiRecords(answer, accounts, UploadedRecordLimit);
    } catch (error) {
      this.logger.warn(`Accounting setup record sorting by AI failed; matching account codes instead. ${(error as Error).message}`);
    }
    return recordsFromRows(rows, accounts);
  }

  async recommend(user: AuthUser): Promise<SetupRecommendations> {
    const companyId = await this.authorize(user);
    const accounts = await this.findSetupAccounts(companyId);

    try {
      const answer =
        accounts.length === 0
          ? null
          : await this.askGemini(AccountingSetupAiPrompt, {
              accounts: accounts.map((account) => ({
                id: account.id.toString(),
                code: account.accountCode,
                title: account.accountTitle,
                level: account.accountLevel,
                type: account.accountType,
                nature: account.accountNature,
                posting: account.isPostingAccount,
              })),
              roles: StandardDefaultAccountMappings.map((role) => ({
                key: `${role.moduleCode}:${role.accountRole}`,
                label: role.label,
                description: role.description,
                accountType: role.accountType,
                postingAccount: role.usageType === 'POSTING',
              })),
            });
      if (answer) return sanitizeAiRecommendations(answer, accounts);
    } catch (error) {
      this.logger.warn(`Accounting setup AI recommendations failed; using account group tags. ${(error as Error).message}`);
    }
    return recommendByGroupTags(accounts);
  }

  private findSetupAccounts(companyId: number): Promise<SetupAccount[]> {
    return this.prisma.chartAccount.findMany({
      where: { companyId, status: ChartAccountStatus.ACTIVE, deletedAt: null },
      select: {
        id: true,
        accountCode: true,
        accountTitle: true,
        accountLevel: true,
        accountType: true,
        accountNature: true,
        accountGroup: true,
        isPostingAccount: true,
        status: true,
        deletedAt: true,
      },
      orderBy: { accountCode: 'asc' },
    });
  }

  /**
   * Start over (decision 2026-12-14): removes the saved chart and its Default Accounts (tax accounts included) so the
   * company can choose a chart again. Only before setup is finished, and only while no other record uses the chart.
   */
  async reset(user: AuthUser) {
    const companyId = await this.authorize(user);
    if ((await this.findStatus(user, companyId)).status === 'COMPLETE') {
      throw new BadRequestException('Accounting setup is finished; the chart can no longer be replaced.');
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.companyAccountMapping.deleteMany({ where: { companyId } });
        // Parent links are Restrict, so clear them before deleting the accounts.
        await tx.chartAccount.updateMany({ where: { companyId }, data: { parentAccountId: null } });
        await tx.chartAccount.deleteMany({ where: { companyId } });
      }, SetupTransactionOptions);
    } catch (error) {
      // Any other record that uses an account (imported bank accounts, parties, transactions) blocks the delete; nothing is removed.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
        throw new BadRequestException(
          'Some records already use this chart, for example imported bank accounts or parties. Remove them first, or continue with this chart.',
        );
      }
      throw error;
    }

    await this.writeSetup(user, companyId, { inProgress: false, path: null, draft: null, draftSavedAt: null });
    return this.findStatus(user, companyId);
  }

  async complete(user: AuthUser, dto: CompleteAccountingSetupDto) {
    const companyId = await this.authorize(user);

    if (dto.mappings.length > 0) {
      await this.accountDefaults.saveMappings(companyId, user.id, dto.mappings);
    }

    const missingRoles = await this.accountDefaults.findMissingRequiredRoles(companyId);
    if (missingRoles.length > 0) {
      throw new BadRequestException(`Set these accounts before finishing: ${missingRoles.join(', ')}.`);
    }

    const groups = dto.standardRecordGroups ?? [];
    if (groups.length > 0) {
      if ((await this.readSetup(companyId)).path !== 'STANDARD') {
        throw new BadRequestException('Default record groups can only be added when the standard Chart of Accounts is used.');
      }
      if (groups.includes('CASH_ADVANCE_TYPES') && !groups.includes('DISBURSEMENT_TYPES')) {
        throw new BadRequestException('Keep Disbursement Types to add Cash Advance Types; they use its Advances To Employees account.');
      }
      const excluded = toStandardRecordExclusions(dto.excludedStandardRecords ?? []);
      if (groups.includes('CASH_ADVANCE_TYPES') && excluded.DISBURSEMENT_TYPES?.has(AdvancesToEmployeesDisbursementType)) {
        throw new BadRequestException(`Keep the ${AdvancesToEmployeesDisbursementType} disbursement type to add Cash Advance Types; they use its account.`);
      }
      await this.prisma.$transaction((tx) => seedStandardRecordGroups(tx, companyId, groups, excluded), SetupTransactionOptions);
    } else if ((await this.readSetup(companyId)).path === 'OWN') {
      // Credit & Debit Types do not post to the chart, so an own chart gets every default (decision 2026-12-14: no longer seeded at company creation).
      await seedCompanyCreditDebitTypesDefaults(this.prisma, companyId);
    }

    const recordFailures: Array<{ name: string; message: string }> = [];
    let createdCount = 0;
    const create = async (name: string, save: () => Promise<unknown>) => {
      try {
        await save();
        createdCount += 1;
      } catch (error) {
        recordFailures.push({ name, message: error instanceof HttpException && error.getStatus() < 500 ? error.message : 'Could not create this record.' });
      }
    };

    // Each module's own create keeps its validation, numbering and audit rules.
    for (const record of dto.records.disbursementTypes) {
      await create(record.name, () =>
        this.disbursementTypes.create(
          user,
          {
            type: DefaultAccountTemplateType.EXPENSE,
            defaultAccountName: record.name,
            accountSetupMode: ServiceAccountSetupMode.EXISTING,
            expenseCoaId: record.expenseCoaId,
          },
          { moduleCode: DisbursementTypesModuleCode, type: DefaultAccountTemplateType.EXPENSE, label: 'disbursement types' },
        ),
      );
    }
    for (const record of dto.records.collectionTypes) {
      await create(record.name, () =>
        this.collectionTypes.create(
          user,
          {
            type: DefaultAccountTemplateType.COLLECTION,
            defaultAccountName: record.name,
            accountSetupMode: ServiceAccountSetupMode.EXISTING,
            revenueCoaId: record.revenueCoaId,
          },
          { moduleCode: CollectionTypesModuleCode, type: DefaultAccountTemplateType.COLLECTION, label: 'collection types' },
        ),
      );
    }
    for (const record of dto.records.services) {
      await create(record.name, () =>
        this.services.create(user, {
          serviceName: record.name,
          serviceType: ServiceMaintenanceType.SALES,
          accountSetupMode: ServiceAccountSetupMode.EXISTING,
          revenueCoaId: record.revenueCoaId,
        }),
      );
    }

    await assignDefaultEmployeePayable(this.prisma, companyId);
    await this.writeSetup(user, companyId, { inProgress: false, path: null, draft: null, draftSavedAt: null });

    return {
      message: 'Accounting setup finished.',
      createdCount,
      recordFailures,
      status: await this.findStatus(user, companyId),
    };
  }

  private async findStatus(user: AuthUser, companyId: number) {
    const chartAccountCount = await this.prisma.chartAccount.count({ where: { companyId, deletedAt: null } });
    const missingRoles = chartAccountCount === 0 ? [] : await this.accountDefaults.findMissingRequiredRoles(companyId);
    const setup = await this.readSetup(companyId);
    // Decision 2026-12-14: setup stays open (Books closed) until the user finishes it, even when every required account is set.
    const status: AccountingSetupStatus = chartAccountCount === 0 ? 'NOT_STARTED' : missingRoles.length > 0 || setup.inProgress ? 'IN_PROGRESS' : 'COMPLETE';

    return {
      status,
      setupPath: chartAccountCount > 0 && setup.inProgress ? setup.path : null,
      chartAccountCount,
      missingRoles,
      canSetUp: canAccessModuleAction(user, companyId, ChartOfAccountsModuleCode, PermissionAction.CREATE),
    };
  }

  private async readSetup(companyId: number): Promise<{ inProgress: boolean; path: AccountingSetupPath | null }> {
    const { company } = await this.moduleSettings.readLayers(companyId, null, AccountingSetupSettingsModuleCode);
    const path = company.path === 'STANDARD' || company.path === 'OWN' ? company.path : null;
    return { inProgress: company.inProgress === true, path };
  }

  private openSetup(user: AuthUser, companyId: number, path: AccountingSetupPath) {
    return this.writeSetup(user, companyId, { inProgress: true, path });
  }

  /** Updates part of the ACCOUNTING_SETUP layer: the open flag, the path and the wizard draft share one row. */
  private async writeSetup(user: AuthUser, companyId: number, patch: Prisma.InputJsonObject) {
    const { company } = await this.moduleSettings.readLayers(companyId, null, AccountingSetupSettingsModuleCode);
    await this.moduleSettings.writeLayer(companyId, null, AccountingSetupSettingsModuleCode, { ...(company as Prisma.InputJsonObject), ...patch }, user.id);
  }

  /** The wizard's unsaved work (decision 2026-12-14): UI state only, restored on reload; every save still goes through the real endpoints. */
  async getDraft(user: AuthUser) {
    const companyId = await this.authorize(user);
    const { company } = await this.moduleSettings.readLayers(companyId, null, AccountingSetupSettingsModuleCode);
    const draft = company.draft && typeof company.draft === 'object' && !Array.isArray(company.draft) ? company.draft : null;
    return { draft, savedAt: draft && typeof company.draftSavedAt === 'string' ? company.draftSavedAt : null };
  }

  async saveDraft(user: AuthUser, dto: SaveAccountingSetupDraftDto) {
    const companyId = await this.authorize(user);
    if ((await this.findStatus(user, companyId)).status === 'COMPLETE') {
      throw new BadRequestException('Accounting setup is finished; there is no draft to save.');
    }
    if (Buffer.byteLength(JSON.stringify(dto.draft)) > DraftByteLimit) {
      throw new BadRequestException('The draft is too large to save; save the chart first.');
    }
    const savedAt = new Date().toISOString();
    await this.writeSetup(user, companyId, { draft: dto.draft as Prisma.InputJsonObject, draftSavedAt: savedAt });
    return { savedAt };
  }

  private async authorize(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, ChartOfAccountsModuleCode, PermissionAction.CREATE, 'You do not have permission to set up the Chart of Accounts.');
    return companyId;
  }

  private async assertChartIsEmpty(companyId: number) {
    const count = await this.prisma.chartAccount.count({ where: { companyId } });
    if (count > 0) {
      throw new BadRequestException('This company already has a Chart of Accounts. Finish the setup from Default Accounts instead.');
    }
  }

  /** Code format check from Module Settings; only STRUCTURED mode has one. */
  private async findCodeFormatFailures(companyId: number, accounts: ValidChartAccountImportRow[]) {
    const settings = await this.chartSettings.getSettings(companyId);
    if (settings.codeMode !== 'STRUCTURED') return [];
    const failures = accounts.flatMap((account) => {
      const reason = validateAccountCode({
        code: account.accountCode,
        accountLevel: account.accountLevel,
        accountType: account.accountType,
        parentCode: account.parentAccountCode ?? null,
        settings,
      });
      return reason ? [{ row: account.rowNumber, message: `${account.accountCode}: ${reason}` }] : [];
    });

    if (failures.length > 0) {
      failures.sort((a, b) => a.row - b.row);
      failures[0].message += ' To keep your own codes, set code mode to typed codes in Module Settings > Chart of Accounts.';
    }
    return failures;
  }

  /** Returns null when no Gemini key is set. */
  private async askGemini(prompt: string, payload: unknown) {
    const apiKey = this.config.get<string>('GEMINI_API_KEY')?.trim();
    if (!apiKey) return null;
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GeminiModel}:generateContent?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: prompt }] },
        contents: [{ role: 'user', parts: [{ text: JSON.stringify(payload) }] }],
        generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
      }),
    });

    if (!response.ok) {
      throw new Error(`Gemini responded ${response.status}.`);
    }

    const body = (await response.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    // Each caller sanitizes the answer against its own input, so its shape is only assumed here.
    return JSON.parse(body.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}') as Record<string, never>;
  }
}
