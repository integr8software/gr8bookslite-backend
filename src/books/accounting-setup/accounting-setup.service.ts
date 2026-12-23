import { BadRequestException, ConflictException, HttpException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { isPrismaForeignKeyError } from '../../common/utils/prisma-error.util';
import { ConfigService } from '@nestjs/config';
import { ChartAccountStatus, CreditDebitMemoKind, Prisma, ServiceAccountSetupMode, ServiceMaintenanceType } from '#gr8neo/prisma/books';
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
import { CashAdvanceTypesService } from '../financial-setup/cash-advance-types/cash-advance-types.service';
import { CreditDebitTypesService } from '../financial-setup/credit-debit-types/credit-debit-types.service';
import { MemoTypeStatus } from '../financial-setup/credit-debit-types/dto/credit-debit-types.dto';
import { DiscountsService } from '../financial-setup/discounts/discounts.service';
import { seedItemCategoryTree } from '../item-management/item-category/seed/item-category.seed';
import {
  findItemCategoryAccountsByTitle,
  findPickedItemCategoryAccounts,
  previewItemCategoryAccountingAccounts,
  toPreservedAccountIds,
} from '../item-management/item-category/utils/item-category-accounting.util';
import { ModuleSettingsService } from '../system-administration/module-settings/module-settings.service';
import type {
  AccountingSetupPath,
  AccountingSetupStatus,
  AnalyzeSetupRecordsDto,
  AnalyzeWorkbookDto,
  CompleteAccountingSetupDto,
  ImportChartOfAccountsDto,
  PreviewChartWorkbookDto,
  PreviewItemCategoryAccountsDto,
  SaveAccountingSetupDraftDto,
  SetupItemCategoryDto,
  SetupRowResultStatus,
  SuggestItemCategoriesDto,
  ResolvePartyAddressesDto,
  NewAccountSuggestionsDto,
} from './dto/accounting-setup.dto';
import {
  AccountingSetupAiPrompt,
  recommendByGroupTags,
  recordsFromRows,
  sanitizeAiRecommendations,
  sanitizeAiRecords,
  SetupRecordsAiPrompt,
  UploadedRecordLimit,
  type AiAnswer,
  type SetupAccount,
  type SetupRecommendations,
  type SetupRecordKind,
} from './utils/accounting-setup-recommendations.util';
import { categoriesFromList, ItemCategoryAiPrompt, sanitizeAiCategories, suggestCategoriesFromTitles } from './utils/item-category-suggestions.util';
import { AddressService } from '../../core/address/address.service';
import { EmployeeReimbursementPayableDisbursementTypeName } from '../financial-setup/disbursement-types/seed/disbursement-type-defaults.seed';
import { findPartyAccountingAccountOptions } from '../parties/utils/party-accounting-account.util';
import { validateChartAccountImport, type ChartAccountImportRow, type ValidChartAccountImportRow } from './utils/chart-account-import.util';
import { addMissingSubGroups, transformChartWorkbookRows } from './utils/chart-workbook-transform.util';
import { buildNewAccountSuggestions, NewAccountAiPrompt, newAccountRolePrompts, type NewAccountSuggestion } from './utils/new-account-suggestions.util';
import { suggestedAccountType } from './utils/suggested-account-fit.util';
import { ChartReviewAiPrompt, findOrphanRows, suggestChartFixes, suggestChartMapping, type AiChartReview } from './utils/chart-preview-suggestions.util';
import {
  mapWorkbookByHeaders,
  sanitizeWorkbookMapping,
  workbookFieldCatalog,
  WorkbookMappingAiPrompt,
  type WorkbookAnalysis,
  type WorkbookSheetSample,
} from './utils/workbook-mapping.util';
import {
  assignDefaultEmployeePayable,
  getStandardRecordGroupPreviews,
  seedCompanyStandardChart,
  newItemCategoryPath,
  StandardRecordAccountCodes,
  toItemCategoryTree,
} from './utils/standard-accounting.seed';

const ChartOfAccountsModuleCode = 'COA';
/** Module Settings layer that marks setup open until Finish: { inProgress, path }. Companies without it finished before this flag existed. */
const AccountingSetupSettingsModuleCode = 'ACCOUNTING_SETUP';
/** Largest wizard draft kept, under the 5 MB body limit of the accounting-setup routes (app.setup.ts). */
const DraftByteLimit = 4 * 1024 * 1024;
const GeminiModel = 'gemini-2.5-flash';
// 3 tries of 30 s plus the waits stay under the wizard's 100 s limit for AI requests (AccountingSetupApi.ts).
const GeminiAttempts = 3;
const GeminiAttemptTimeoutMs = 30_000;
const GeminiRetryDelayMs = 1_000;
// Seeding or importing a whole chart takes longer than a single maintenance save.
const SetupTransactionOptions = { maxWait: 10_000, timeout: 120_000 };
/** Longest cell text taken from an uploaded workbook. */
const CellTextLimit = 300;
const cellText = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value).trim().slice(0, CellTextLimit) : '';
const ItemCategoryModuleCode = 'IC';
/** A Finish older than this is treated as interrupted, so its lock no longer blocks a retry. */
const FinishLockMs = 5 * 60 * 1000;

type SetupRowResult = { status: SetupRowResultStatus; kind: string; name: string; message?: string; at: string };

type SetupRecordKey = 'disbursementTypes' | 'collectionTypes' | 'services' | 'creditDebitTypes' | 'cashAdvanceTypes' | 'itemCategories' | 'discounts';
/** How a PENDING row's record is found again; credit and debit types are unique per memo kind. */
type ExistingRecordLookup =
  | { kind: Exclude<SetupRecordKey, 'creditDebitTypes'>; name: string }
  | { kind: 'creditDebitTypes'; name: string; memoKind: CreditDebitMemoKind };

/** Reads the stored Finish results; entries with the wrong shape are ignored. */
function toSetupResults(value: unknown): Record<string, SetupRowResult> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(
      (entry): entry is [string, SetupRowResult] =>
        typeof entry[1] === 'object' && entry[1] !== null && ['SAVED', 'FAILED', 'SKIPPED', 'PENDING'].includes((entry[1] as SetupRowResult).status),
    ),
  );
}

/** Keeps only the uploading step's kind of an AI answer. */
const onlyKind = (answer: Omit<AiAnswer, 'mappings'>, kind?: SetupRecordKind): Omit<AiAnswer, 'mappings'> => (kind ? { [kind]: answer[kind] ?? [] } : answer);

/** Gemini refused the request itself, so trying again cannot help. */
class GeminiRefusedError extends Error {}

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
    private readonly cashAdvanceTypes: CashAdvanceTypesService,
    private readonly discounts: DiscountsService,
    private readonly creditDebitTypes: CreditDebitTypesService,
    private readonly addresses: AddressService,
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
    // Records are created at Finish, from the rows the user keeps and edits in the record steps.
    await this.prisma.$transaction((tx) => seedCompanyStandardChart(tx, companyId), SetupTransactionOptions);
    return this.findStatus(user, companyId);
  }

  /**
   * Default record groups setup can seed, with each record's details and, when the company's chart has it, its account title.
   * Cash Advance Types start from the company's Employee Advances account when it is set (decision 2026-12-15).
   */
  async getStandardRecordGroups(user: AuthUser) {
    const companyId = await this.authorize(user);
    const [accounts, advanceMapping] = await Promise.all([
      this.prisma.chartAccount.findMany({
        where: { companyId, deletedAt: null, accountCode: { in: [...StandardRecordAccountCodes] } },
        select: { accountCode: true, accountTitle: true },
      }),
      this.prisma.companyAccountMapping.findFirst({
        where: { companyId, moduleCode: 'PM', accountRole: 'EMPLOYEE_ADVANCE_ACCOUNT' },
        select: { chartAccount: { select: { accountCode: true, accountTitle: true, status: true, deletedAt: true, isPostingAccount: true } } },
      }),
    ]);
    const advance = advanceMapping?.chartAccount;
    const advanceAccount =
      advance && advance.status === ChartAccountStatus.ACTIVE && !advance.deletedAt && advance.isPostingAccount
        ? { accountCode: advance.accountCode, accountTitle: advance.accountTitle }
        : undefined;
    return getStandardRecordGroupPreviews(new Map(accounts.map((account) => [account.accountCode, account.accountTitle])), advanceAccount);
  }

  /** Own chart: item categories suggested from its account titles and an optional uploaded list. Saves nothing. */
  async suggestItemCategories(user: AuthUser, dto: SuggestItemCategoriesDto) {
    const companyId = await this.authorize(user);
    const accounts = (await this.findSetupAccounts(companyId)).filter((account) => account.isPostingAccount);
    const titles = accounts.map((account) => account.accountTitle);
    const rows = (dto.rows ?? []).slice(0, UploadedRecordLimit).map((row) => (Array.isArray(row) ? row.slice(0, 100).map(cellText) : []));

    let aiFailed = false;
    try {
      // Only titles and types are sent, never codes, ids or amounts.
      const answer = await this.askGemini(ItemCategoryAiPrompt, {
        accounts: accounts.map((account) => ({ title: account.accountTitle, type: account.accountType })),
        headers: dto.headers ?? [],
        rows,
      });
      if (answer) return { source: 'AI' as const, categories: sanitizeAiCategories(answer, titles) };
    } catch (error) {
      this.logger.warn(`Accounting setup item category suggestions by AI failed; reading account titles instead. ${(error as Error).message}`);
      aiFailed = true;
    }
    return rows.length > 0
      ? { source: 'LIST' as const, categories: categoriesFromList(rows), aiFailed }
      : { source: 'TITLES' as const, categories: suggestCategoriesFromTitles(titles), aiFailed };
  }

  /** For each top-level category name: the accounts it would reuse and the ones Finish would create (accountId null). */
  async previewItemCategoryAccounts(user: AuthUser, dto: PreviewItemCategoryAccountsDto) {
    const companyId = await this.authorize(user);
    const names = [...new Set(dto.names.map((name) => name.trim()).filter(Boolean))];
    return Promise.all(
      names.map(async (name) => {
        try {
          return { name, accounts: await previewItemCategoryAccountingAccounts(this.prisma, companyId, name), message: null };
        } catch (error) {
          // A missing Item Categories group in Default Accounts: the step shows why instead of a preview.
          return { name, accounts: [], message: error instanceof HttpException ? error.message : 'Could not check the accounts for this category.' };
        }
      }),
    );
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
              reportAlias: account.reportAlias,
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
    const sheetRows = dto.rows.map((row) => ({
      rowNumber: row.rowNumber,
      cells: Object.fromEntries(Object.entries(row.cells ?? {}).map(([header, value]) => [header, cellText(value)])),
    }));
    const mapping = { columns: dto.mapping.columns ?? {}, values: dto.mapping.values ?? {} };
    const transformed = transformChartWorkbookRows(sheetRows, mapping);
    const { rows, addedRowNumbers } = addMissingSubGroups(transformed, dto.groups);
    const { accounts, failures } = validateChartAccountImport(rows);
    // Checked even when other rows fail, so a code format problem shows in the preview and not only on Save.
    const formatFailures = await this.findCodeFormatFailures(companyId, accounts);
    const review = await this.reviewChartByAi(rows);
    return {
      rows,
      addedRowNumbers,
      failures: [...failures, ...formatFailures],
      suggestions: suggestChartFixes(rows, addedRowNumbers, review),
      mappingSuggestions: suggestChartMapping(sheetRows, mapping),
    };
  }

  /**
   * Splits one-line addresses from an old system ("..., Sampaloc II, CITY OF DASMARIÑAS, CAVITE") into a known barangay, city or
   * municipality and province, by trying the last parts of each line against the address list. Lines that match nothing stay null.
   */
  async resolvePartyAddresses(user: AuthUser, dto: ResolvePartyAddressesDto) {
    await this.authorize(user);
    const resolveLine = async (text: string) => {
      const parts = text
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean);
      // The province can be one part ("CAVITE") or two ("NCR, SECOND DISTRICT").
      for (const provinceParts of [1, 2]) {
        const province = parts.slice(-provinceParts).join(', ');
        const [barangay, cityMunicipality] = parts.slice(-provinceParts - 2, -provinceParts);
        if (!barangay || !cityMunicipality) continue;
        const found = await this.addresses.resolveNames({ barangay, cityMunicipality, province }).catch(() => null);
        if (found) {
          return {
            addressLine1: parts.slice(0, -provinceParts - 2).join(', '),
            barangay: found.barangay.name,
            cityMunicipality: found.cityMunicipality.name,
            province: found.province.name,
          };
        }
      }
      return null;
    };
    const results: Array<Awaited<ReturnType<typeof resolveLine>>> = [];
    // In small batches, so a long party list does not open hundreds of queries at once.
    for (let start = 0; start < dto.addresses.length; start += 25) {
      results.push(...(await Promise.all(dto.addresses.slice(start, start + 25).map(resolveLine))));
    }
    return { addresses: results };
  }

  /**
   * Employees need an Employee Payable disbursement type, which an own chart's records rarely include. When none exists and Default
   * Accounts names the Employee Payable account, "Employee Reimbursement Payable" is created on it, so Finish can give it to the
   * employees imported during setup (decision 2026-12-15).
   */
  private async ensureEmployeePayableType(user: AuthUser, companyId: number) {
    const { defaultAccounts } = await findPartyAccountingAccountOptions(this.prisma, companyId);
    if (defaultAccounts.employeePayableAccount) return;
    const mapping = await this.prisma.companyAccountMapping.findFirst({
      where: { companyId, moduleCode: 'PM', accountRole: 'EMPLOYEE_PAYABLE_ACCOUNT' },
      select: { chartAccountId: true },
    });
    if (!mapping) return;
    try {
      await this.disbursementTypes.create(
        user,
        { defaultAccountName: EmployeeReimbursementPayableDisbursementTypeName, expenseCoaId: mapping.chartAccountId.toString() },
        { moduleCode: DisbursementTypesModuleCode, label: 'disbursement types' },
      );
    } catch (error) {
      this.logger.warn(`Accounting setup could not create the Employee Payable disbursement type. ${(error as Error).message}`);
    }
  }

  /** Asks AI for orphan parents, title typos and misread types. Without AI the preview keeps its rule-based suggestions. */
  private async reviewChartByAi(rows: ChartAccountImportRow[]): Promise<AiChartReview> {
    try {
      const answer = await this.askGemini(ChartReviewAiPrompt, {
        accounts: rows.map((row) => ({
          row: row.rowNumber,
          code: row.accountCode,
          title: row.accountTitle,
          type: row.accountType,
          nature: row.accountNature,
          parent: row.parentAccountCode,
          posting: row.isPostingAccount,
        })),
        orphans: findOrphanRows(rows).map(({ row, candidates }) => ({ row: row.rowNumber, candidates: candidates.map((group) => group.accountCode) })),
      });
      return (answer as AiChartReview | null) ?? {};
    } catch (error) {
      this.logger.warn(`Accounting setup chart review by AI failed; using rule-based suggestions. ${(error as Error).message}`);
      return {};
    }
  }

  /**
   * Reads the company's own record list on its chart's accounts. With a kind (the step it was uploaded from) every row becomes
   * that kind; rows without a fitting account are kept with an empty account for the user to complete (decision 2026-12-15).
   */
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
        kind: dto.kind ?? null,
      });
      if (answer) return sanitizeAiRecords(onlyKind(answer, dto.kind), accounts, UploadedRecordLimit, true);
    } catch (error) {
      this.logger.warn(`Accounting setup record sorting by AI failed; matching account codes instead. ${(error as Error).message}`);
    }
    return recordsFromRows(rows, accounts, dto.kind);
  }

  async recommend(user: AuthUser): Promise<SetupRecommendations> {
    const companyId = await this.authorize(user);
    const [accounts, savedMappings] = await Promise.all([
      this.findSetupAccounts(companyId),
      this.prisma.companyAccountMapping.findMany({ where: { companyId }, select: { moduleCode: true, accountRole: true, chartAccountId: true } }),
    ]);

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
                accountType: suggestedAccountType(role),
                postingAccount: role.usageType === 'POSTING',
              })),
            });
      if (answer) return sanitizeAiRecommendations(answer, accounts, savedMappings);
    } catch (error) {
      this.logger.warn(`Accounting setup AI recommendations failed; using account group tags. ${(error as Error).message}`);
      return { ...recommendByGroupTags(accounts, savedMappings), aiFailed: true };
    }
    return recommendByGroupTags(accounts, savedMappings);
  }

  /** One-click accounts for empty Default Accounts roles (decision 2026-12-16): AI picks parent and title; codes and checks are ours. */
  async suggestNewAccounts(user: AuthUser, dto: NewAccountSuggestionsDto): Promise<NewAccountSuggestion[]> {
    const companyId = await this.authorize(user);
    const roles = newAccountRolePrompts(dto.roles);
    if (roles.length === 0) return [];
    const used = dto.usedAccountIds ?? [];
    const accounts = await this.prisma.chartAccount.findMany({
      where: { companyId, deletedAt: null },
      select: {
        id: true,
        parentAccountId: true,
        accountCode: true,
        accountTitle: true,
        accountLevel: true,
        accountType: true,
        isPostingAccount: true,
        status: true,
        deletedAt: true,
      },
    });
    try {
      const answer = await this.askGemini(NewAccountAiPrompt, {
        roles,
        groups: accounts
          .filter((account) => !account.isPostingAccount && account.status === ChartAccountStatus.ACTIVE)
          .map((account) => ({
            id: account.id.toString(),
            code: account.accountCode,
            title: account.accountTitle,
            level: account.accountLevel,
            type: account.accountType,
          })),
        postings: accounts
          .filter((account) => account.isPostingAccount && account.status === ChartAccountStatus.ACTIVE && !used.includes(account.id.toString()))
          .map((account) => ({ id: account.id.toString(), code: account.accountCode, title: account.accountTitle, type: account.accountType })),
      });
      // Without AI no account is invented: the user adds one with Add Account Title.
      return answer ? buildNewAccountSuggestions(dto.roles, accounts, answer, used) : [];
    } catch (error) {
      this.logger.warn(`Accounting setup new account suggestions by AI failed. ${(error as Error).message}`);
      // An empty list would read as "nothing fits"; the form shows this error with Try again.
      throw new ServiceUnavailableException('AI did not answer. Try again, or choose the accounts yourself.');
    }
  }

  private findSetupAccounts(companyId: number): Promise<SetupAccount[]> {
    return this.prisma.chartAccount.findMany({
      where: { companyId, status: ChartAccountStatus.ACTIVE, deletedAt: null },
      select: {
        id: true,
        parentAccountId: true,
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
   * Start over (decision 2026-12-14): removes the saved chart, its Default Accounts (tax accounts included) and Services Maintenance so the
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
        await tx.serviceMaintenance.deleteMany({ where: { companyId } });
        // Parent links are Restrict, so clear them before deleting the accounts.
        await tx.chartAccount.updateMany({ where: { companyId }, data: { parentAccountId: null } });
        await tx.chartAccount.deleteMany({ where: { companyId } });
      }, SetupTransactionOptions);
    } catch (error) {
      // Any other record that uses an account (imported bank accounts, parties, transactions) blocks the delete; nothing is removed.
      if (isPrismaForeignKeyError(error)) {
        throw new BadRequestException(
          'Some records already use this chart, for example imported bank accounts or parties. Remove them first, or continue with this chart.',
        );
      }
      throw error;
    }

    await this.writeSetup(user, companyId, { inProgress: false, path: null, draft: null, draftSavedAt: null, results: null, finishingAt: null });
    return this.findStatus(user, companyId);
  }

  /**
   * Finish (decision 2026-12-15). Each row is created through its module, which keeps its own transaction, permission, numbering and
   * audit. Its result is kept by row key in the ACCOUNTING_SETUP layer, so a retry, a reload or a lost response never creates a saved
   * row again. Setup closes only when every sent row is saved or explicitly skipped; otherwise it stays in progress with its draft.
   * Only the chart and the required Default Accounts block Finish; every record row is optional.
   */
  async complete(user: AuthUser, dto: CompleteAccountingSetupDto) {
    const companyId = await this.authorize(user);
    const current = await this.findStatus(user, companyId);
    if (current.status === 'COMPLETE') {
      // A repeated Finish (for example after a lost response) creates nothing.
      return {
        message: 'Accounting setup is already finished.',
        createdCount: 0,
        recordFailures: [],
        results: await this.readResults(companyId),
        complete: true,
        status: current,
      };
    }

    await this.claimFinish(user, companyId);
    try {
      return await this.runFinish(user, companyId, dto);
    } finally {
      await this.writeSetup(user, companyId, { finishingAt: null });
    }
  }

  private async runFinish(user: AuthUser, companyId: number, dto: CompleteAccountingSetupDto) {
    if (dto.mappings.length > 0) {
      await this.accountDefaults.saveMappings(companyId, user.id, dto.mappings);
    }

    const missingRoles = await this.accountDefaults.findMissingRequiredRoles(companyId);
    if (missingRoles.length > 0) {
      throw new BadRequestException(`Set these accounts before finishing: ${missingRoles.join(', ')}.`);
    }

    const results = await this.readResults(companyId);
    // Rows a crashed or interrupted Finish started but did not record: they are looked up before being created again.
    const startedBefore = new Set(Object.keys(results).filter((key) => results[key].status === 'PENDING'));
    const skipKeys = new Set(dto.skipKeys ?? []);
    const sentKeys: string[] = [];
    let createdCount = 0;
    const failureMessage = (error: unknown, fallback: string) => (error instanceof HttpException && error.getStatus() < 500 ? error.message : fallback);
    const saveProgress = () => this.writeSetup(user, companyId, { results });

    /**
     * One group of rows. Each row not yet saved is marked PENDING (one write) before its module creates it, then the group's
     * results are written. A row still PENDING from an earlier Finish whose record now exists is adopted as SAVED, so a crash
     * between a module's save and the result write never makes the user skip a row that is in fact saved.
     */
    const runGroup = async (kind: SetupRecordKey, rows: Array<{ key?: string; name: string; lookup: ExistingRecordLookup; save: () => Promise<unknown> }>) => {
      const keyed = rows.map((row) => ({ ...row, key: row.key ?? `${kind}:${row.name.trim().toLowerCase()}` }));
      const at = () => new Date().toISOString();
      keyed.forEach((row) => sentKeys.push(row.key));
      const open = keyed.filter((row) => results[row.key]?.status !== 'SAVED');
      if (open.length === 0) return;
      for (const row of open) {
        results[row.key] = skipKeys.has(row.key)
          ? { status: 'SKIPPED', kind, name: row.name, at: at() }
          : { status: 'PENDING', kind, name: row.name, at: at() };
      }
      await saveProgress();
      for (const row of open) {
        if (results[row.key].status === 'SKIPPED') continue;
        try {
          if (startedBefore.has(row.key) && (await this.findExistingRecord(companyId, row.lookup))) {
            results[row.key] = { status: 'SAVED', kind, name: row.name, message: 'Found already saved.', at: at() };
            continue;
          }
          await row.save();
          results[row.key] = { status: 'SAVED', kind, name: row.name, at: at() };
          createdCount += 1;
        } catch (error) {
          results[row.key] = { status: 'FAILED', kind, name: row.name, message: failureMessage(error, 'Could not create this record.'), at: at() };
        }
      }
      await saveProgress();
    };

    await runGroup(
      'disbursementTypes',
      dto.records.disbursementTypes.map((record) => ({
        key: record.key,
        name: record.name,
        lookup: { kind: 'disbursementTypes', name: record.name },
        save: () =>
          this.disbursementTypes.create(
            user,
            { defaultAccountName: record.name, expenseCoaId: record.expenseCoaId },
            { moduleCode: DisbursementTypesModuleCode, label: 'disbursement types' },
          ),
      })),
    );
    await runGroup(
      'collectionTypes',
      dto.records.collectionTypes.map((record) => ({
        key: record.key,
        name: record.name,
        lookup: { kind: 'collectionTypes', name: record.name },
        save: () =>
          this.collectionTypes.create(
            user,
            { defaultAccountName: record.name, revenueCoaId: record.revenueCoaId },
            { moduleCode: CollectionTypesModuleCode, label: 'collection types' },
          ),
      })),
    );
    await runGroup(
      'services',
      dto.records.services.map((record) => ({
        key: record.key,
        name: record.name,
        lookup: { kind: 'services', name: record.name },
        save: () =>
          this.services.create(user, {
            serviceName: record.name,
            serviceType: ServiceMaintenanceType.SALES,
            accountSetupMode: ServiceAccountSetupMode.EXISTING,
            revenueCoaId: record.revenueCoaId,
          }),
      })),
    );
    await runGroup(
      'creditDebitTypes',
      (dto.records.creditDebitTypes ?? []).map(({ key, ...memoType }) => ({
        key,
        name: memoType.name,
        lookup: { kind: 'creditDebitTypes', name: memoType.name, memoKind: memoType.memoKind },
        save: () => this.creditDebitTypes.create(user, { ...memoType, status: MemoTypeStatus.ACTIVE }),
      })),
    );
    await runGroup(
      'cashAdvanceTypes',
      (dto.records.cashAdvanceTypes ?? []).map((record) => ({
        key: record.key,
        name: record.name,
        lookup: { kind: 'cashAdvanceTypes', name: record.name },
        save: () => this.cashAdvanceTypes.save(user, { name: record.name, advanceAccountId: record.advanceAccountId }),
      })),
    );
    // Each top-level category is its own branch and transaction, saved exactly as approved.
    await runGroup(
      'itemCategories',
      (dto.records.itemCategories ?? []).map((category, position) => ({
        key: category.key,
        name: category.name,
        lookup: { kind: 'itemCategories', name: category.name },
        save: () => this.saveItemCategoryBranch(user, companyId, category, position),
      })),
    );
    await runGroup(
      'discounts',
      (dto.records.discounts ?? []).map(({ key, ...discount }) => ({
        key,
        name: discount.name,
        lookup: { kind: 'discounts', name: discount.name },
        save: () => this.discounts.create(user, discount),
      })),
    );

    const failed = [...new Set(sentKeys)].filter((key) => results[key]?.status === 'FAILED');
    const complete = failed.length === 0;
    if (complete) {
      await this.ensureEmployeePayableType(user, companyId);
      await assignDefaultEmployeePayable(this.prisma, companyId);
      await this.writeSetup(user, companyId, { inProgress: false, path: null, draft: null, draftSavedAt: null, results });
    } else {
      await saveProgress();
    }

    return {
      message: complete
        ? 'Accounting setup finished.'
        : `${failed.length} row(s) could not be saved. Fix them and finish again, or skip them. Saved rows are kept.`,
      createdCount,
      recordFailures: failed.map((key) => ({ key, name: results[key].name, message: results[key].message ?? '' })),
      results,
      complete,
      status: await this.findStatus(user, companyId),
    };
  }

  /** One top-level category with the sub-categories the user kept. New accounts are created only when the user approved them. */
  private async saveItemCategoryBranch(user: AuthUser, companyId: number, category: SetupItemCategoryDto, position: number) {
    ensureModuleAction(user, companyId, ItemCategoryModuleCode, PermissionAction.CREATE, 'You do not have permission to add item categories.');
    // Accounts the user picked win (decision 2026-12-16); only roles still without an account need approval to be created.
    const picked = await findPickedItemCategoryAccounts(this.prisma, companyId, category);
    if (!category.approveNewAccounts) {
      const missing = (await previewItemCategoryAccountingAccounts(this.prisma, companyId, category.name)).filter(
        (account) => !account.accountId && !picked.labels.has(account.label),
      );
      if (missing.length > 0) {
        throw new BadRequestException(`Approve the new accounts first: ${missing.map((account) => account.accountTitle).join(', ')}.`);
      }
    }
    // An account with the exact title elsewhere in the chart is reused, never created twice (decision 2026-12-15).
    const existing = {
      ...toPreservedAccountIds(await findItemCategoryAccountsByTitle(this.prisma, companyId, category.name.trim())),
      ...picked.accountIds,
    };
    return this.prisma.$transaction(
      (tx) => seedItemCategoryTree(tx, companyId, toItemCategoryTree(category), newItemCategoryPath(position), existing),
      SetupTransactionOptions,
    );
  }

  /** Whether the record a PENDING row stands for already exists, by company and name (case-insensitive), as each module names it. */
  private async findExistingRecord(companyId: number, lookup: ExistingRecordLookup) {
    const name = { equals: lookup.name.trim(), mode: Prisma.QueryMode.insensitive };
    const select = { id: true } as const;
    switch (lookup.kind) {
      case 'disbursementTypes':
        return this.prisma.disbursementType.findFirst({ where: { companyId, name }, select });
      case 'collectionTypes':
        return this.prisma.collectionType.findFirst({ where: { companyId, name }, select });
      case 'services':
        return this.prisma.serviceMaintenance.findFirst({ where: { companyId, serviceName: name }, select });
      case 'creditDebitTypes':
        return this.prisma.creditDebitType.findFirst({ where: { companyId, memoKind: lookup.memoKind, name }, select });
      case 'cashAdvanceTypes':
        return this.prisma.cashAdvanceType.findFirst({ where: { companyId, name }, select });
      case 'discounts':
        return this.prisma.discount.findFirst({ where: { companyId, name, deletedAt: null }, select });
      case 'itemCategories':
        return this.prisma.itemCategory.findFirst({ where: { companyId, parentId: null, name, deletedAt: null }, select });
    }
  }

  private async readResults(companyId: number): Promise<Record<string, SetupRowResult>> {
    const { company } = await this.moduleSettings.readLayers(companyId, null, AccountingSetupSettingsModuleCode);
    return toSetupResults(company.results);
  }

  /**
   * Marks Finish as running. A Finish started less than FinishLockMs ago for the same company is refused, so two requests never
   * create the same rows. The row update locks the setup row until this short transaction commits (no raw SQL).
   */
  private async claimFinish(user: AuthUser, companyId: number) {
    await this.writeSetup(user, companyId, {});
    await this.prisma.$transaction(async (tx) => {
      const where = { companyId, branchUnitId: null, moduleCode: AccountingSetupSettingsModuleCode };
      const row = await tx.moduleSetting.findFirst({ where, orderBy: { id: 'asc' }, select: { id: true } });
      if (!row) return;
      // Locks the setup row until commit.
      await tx.moduleSetting.update({ where: { id: row.id }, data: { updatedAt: new Date() } });
      const { company } = await this.moduleSettings.readLayers(companyId, null, AccountingSetupSettingsModuleCode, tx);
      const startedAt = typeof company.finishingAt === 'string' ? Date.parse(company.finishingAt) : Number.NaN;
      if (Date.now() - startedAt < FinishLockMs) {
        throw new ConflictException('Finish is already running for this company. Wait a moment, then reload the page.');
      }
      await tx.moduleSetting.update({
        where: { id: row.id },
        data: { settings: { ...(company as Prisma.InputJsonObject), finishingAt: new Date().toISOString() }, updatedByUserId: user.id },
      });
    });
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
    return { draft, savedAt: draft && typeof company.draftSavedAt === 'string' ? company.draftSavedAt : null, results: toSetupResults(company.results) };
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
      // Flagged so the wizard can offer one click to keep the file's own codes (QA 2026-12-17).
      return reason ? [{ row: account.rowNumber, message: `${account.accountCode}: ${reason}`, codeFormat: true }] : [];
    });

    // The wizard's banner offers Keep my own codes for every flagged row, so no row carries the hint.
    return failures.sort((a, b) => a.row - b.row);
  }

  /** Returns null when no Gemini key is set. A failed try is repeated; the last error is thrown. */
  private async askGemini(prompt: string, payload: unknown) {
    const apiKey = this.config.get<string>('GEMINI_API_KEY')?.trim();
    if (!apiKey) return null;
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.requestGemini(apiKey, prompt, payload);
      } catch (error) {
        // A refused request (bad key, bad input) fails the same way every time.
        if (attempt >= GeminiAttempts || error instanceof GeminiRefusedError) throw error;
        this.logger.warn(`Accounting setup AI try ${attempt} of ${GeminiAttempts} failed; trying again. ${(error as Error).message}`);
        await new Promise((resolve) => setTimeout(resolve, GeminiRetryDelayMs * attempt));
      }
    }
  }

  private async requestGemini(apiKey: string, prompt: string, payload: unknown) {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GeminiModel}:generateContent?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: prompt }] },
        contents: [{ role: 'user', parts: [{ text: JSON.stringify(payload) }] }],
        generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
      }),
      signal: AbortSignal.timeout(GeminiAttemptTimeoutMs),
    });

    if (!response.ok) {
      const message = `Gemini responded ${response.status}.`;
      const canRetry = response.status >= 500 || response.status === 429 || response.status === 408;
      throw canRetry ? new Error(message) : new GeminiRefusedError(message);
    }

    const body = (await response.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    const text = body.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error('Gemini sent an empty answer.');
    // Each caller sanitizes the answer against its own input, so its shape is only assumed here.
    return JSON.parse(text) as Record<string, never>;
  }
}
