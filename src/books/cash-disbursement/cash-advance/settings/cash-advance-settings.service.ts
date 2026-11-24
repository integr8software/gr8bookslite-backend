import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { PartyStatus, Prisma } from '#gr8neo/prisma/books';
import { CashAdvanceSettingsPermissionCode } from '../../../../common/constants/module-permission-catalog.constant';
import { PermissionAction } from '../../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { writeModuleAuditEvent, type AuditLogDetails } from '../../../../common/utils/audit-trail.util';
import { parsePositiveBigIntId } from '../../../../common/utils/id.util';
import { ensureModuleAction } from '../../../../common/utils/module-permissions.util';
import { CoreLookupService } from '../../../../core/access/core-lookup.service';
import { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import {
  ModuleSettingsService,
  type ModuleSettingClient,
  type ModuleSettingValues,
} from '../../../system-administration/module-settings/module-settings.service';
import {
  CashAdvanceDueDateBases,
  CashAdvanceJvReleaseModes,
  CashAdvanceOverLimitSubmissions,
  CashAdvanceRefundDocumentTypes,
  CashAdvanceRequestPolicies,
  SaveCashAdvanceSettingsDto,
  type CashAdvanceJvReleaseMode,
  type CashAdvanceOverLimitSubmission,
  type CashAdvanceRefundDocumentType,
  type CashAdvanceRequestPolicy,
} from './dto/save-cash-advance-settings.dto';

export const CashAdvanceSettingsModuleCode = 'CA';

export type CashAdvanceSettings = {
  defaultDueDateBasis: (typeof CashAdvanceDueDateBases)[number];
  requestPolicy: CashAdvanceRequestPolicy;
  allowPartialReturns: boolean;
  allowExcessReimbursement: boolean;
  allowMultipleLiquidationJvs: boolean;
  autoSalaryDeduction: boolean;
  reminderEnabled: boolean;
  reminderDaysBefore: number;
  overdueAlertsEnabled: boolean;
  useBusinessHours: boolean;
  approvalAmountEnabled: boolean;
  autoCloseEnabled: boolean;
  journalVoucherReleaseMode: CashAdvanceJvReleaseMode;
  dueOffset: number;
  dueOffsetUnit: 'HOURS' | 'DAYS';
  defaultLiquidationDueDays: number;
  // Elapsed hours used when the Cash Advance Type has no Liquidation Term.
  defaultLiquidationHours: number;
  allowLiquidationTermOverride: boolean;
  // Company default employee limit: applies when an employee has no limit. Never a type limit.
  defaultLimit: number | null;
  overLimitSubmission: CashAdvanceOverLimitSubmission;
  allowMultipleRefundDestinations: boolean;
  allowedRefundDocumentTypes: CashAdvanceRefundDocumentType[];
  // Fallback Employee Payable account (Chart of Accounts ID) for reimbursements when the employee has no payable Disbursement Type.
  employeePayableAccountId: string | null;
};

/** System defaults. Nothing is persisted for them; the resolver applies them when no layer sets a valid value. */
export const DefaultCashAdvanceSettings: CashAdvanceSettings = {
  defaultDueDateBasis: 'CASH_RELEASE',
  requestPolicy: 'WITHIN_LIMIT',
  allowPartialReturns: true,
  allowExcessReimbursement: true,
  allowMultipleLiquidationJvs: true,
  autoSalaryDeduction: false,
  reminderEnabled: false,
  reminderDaysBefore: 2,
  overdueAlertsEnabled: false,
  useBusinessHours: false,
  approvalAmountEnabled: false,
  autoCloseEnabled: true,
  journalVoucherReleaseMode: 'COMBINED',
  dueOffset: 24,
  dueOffsetUnit: 'HOURS',
  defaultLiquidationDueDays: 7,
  defaultLiquidationHours: 48,
  allowLiquidationTermOverride: false,
  defaultLimit: null,
  overLimitSubmission: 'BLOCK',
  allowMultipleRefundDestinations: false,
  allowedRefundDocumentTypes: ['AR'],
  employeePayableAccountId: null,
};

type SettingKey = keyof CashAdvanceSettings;
/** Reads one key from one persisted layer; `undefined` means "not set or invalid here". */
type SettingParser<K extends SettingKey> = (raw: ModuleSettingValues) => CashAdvanceSettings[K] | undefined;

const isWholeNumberBetween = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
const booleanSetting =
  <K extends SettingKey>(key: K): SettingParser<K> =>
  (raw) =>
    (typeof raw[key] === 'boolean' ? raw[key] : undefined) as CashAdvanceSettings[K] | undefined;
const enumSetting =
  <K extends SettingKey>(key: K, values: readonly string[]): SettingParser<K> =>
  (raw) =>
    (typeof raw[key] === 'string' && values.includes(raw[key]) ? raw[key] : undefined) as CashAdvanceSettings[K] | undefined;

const CashAdvanceSettingParsers: { [K in SettingKey]: SettingParser<K> } = {
  defaultDueDateBasis: enumSetting('defaultDueDateBasis', CashAdvanceDueDateBases),
  requestPolicy: enumSetting('requestPolicy', CashAdvanceRequestPolicies),
  allowPartialReturns: booleanSetting('allowPartialReturns'),
  allowExcessReimbursement: booleanSetting('allowExcessReimbursement'),
  allowMultipleLiquidationJvs: booleanSetting('allowMultipleLiquidationJvs'),
  autoSalaryDeduction: booleanSetting('autoSalaryDeduction'),
  reminderEnabled: booleanSetting('reminderEnabled'),
  reminderDaysBefore: (raw) => (isWholeNumberBetween(raw.reminderDaysBefore, 1, 365) ? raw.reminderDaysBefore : undefined),
  overdueAlertsEnabled: booleanSetting('overdueAlertsEnabled'),
  useBusinessHours: booleanSetting('useBusinessHours'),
  approvalAmountEnabled: booleanSetting('approvalAmountEnabled'),
  autoCloseEnabled: booleanSetting('autoCloseEnabled'),
  journalVoucherReleaseMode: enumSetting('journalVoucherReleaseMode', CashAdvanceJvReleaseModes),
  dueOffset: (raw) => (isWholeNumberBetween(raw.dueOffset, 1, 8760) ? raw.dueOffset : undefined),
  dueOffsetUnit: enumSetting('dueOffsetUnit', ['HOURS', 'DAYS']),
  defaultLiquidationDueDays: (raw) => (isWholeNumberBetween(raw.defaultLiquidationDueDays, 0, 3650) ? raw.defaultLiquidationDueDays : undefined),
  // Settings saved before hour-based liquidation stored only calendar days; keep their behavior as elapsed hours.
  defaultLiquidationHours: (raw) =>
    isWholeNumberBetween(raw.defaultLiquidationHours, 1, 8760)
      ? raw.defaultLiquidationHours
      : isWholeNumberBetween(raw.defaultLiquidationDueDays, 1, 365)
        ? raw.defaultLiquidationDueDays * 24
        : undefined,
  allowLiquidationTermOverride: booleanSetting('allowLiquidationTermOverride'),
  // An explicit null is a configured "no company default limit".
  defaultLimit: (raw) =>
    raw.defaultLimit === null
      ? null
      : typeof raw.defaultLimit === 'number' && Number.isFinite(raw.defaultLimit) && raw.defaultLimit >= 0
        ? raw.defaultLimit
        : undefined,
  overLimitSubmission: enumSetting('overLimitSubmission', CashAdvanceOverLimitSubmissions),
  allowMultipleRefundDestinations: booleanSetting('allowMultipleRefundDestinations'),
  allowedRefundDocumentTypes: (raw) => {
    const value = raw.allowedRefundDocumentTypes;
    return Array.isArray(value) && value.length > 0 && value.every((type) => CashAdvanceRefundDocumentTypes.some((allowed) => allowed === type))
      ? [...new Set(value as CashAdvanceRefundDocumentType[])]
      : undefined;
  },
  // An explicit null is a configured "no fallback account".
  employeePayableAccountId: (raw) =>
    raw.employeePayableAccountId === null
      ? null
      : typeof raw.employeePayableAccountId === 'string' && /^[1-9]\d*$/.test(raw.employeePayableAccountId)
        ? raw.employeePayableAccountId
        : undefined,
};

const SettingKeys = Object.keys(DefaultCashAdvanceSettings) as SettingKey[];

function parseLayer(raw: ModuleSettingValues | null): Partial<CashAdvanceSettings> {
  if (!raw) return {};
  const parsed: Partial<Record<SettingKey, unknown>> = {};
  for (const key of SettingKeys) {
    const value = CashAdvanceSettingParsers[key](raw);
    if (value !== undefined) parsed[key] = value;
  }
  return parsed as Partial<CashAdvanceSettings>;
}

function sameValue(first: unknown, second: unknown) {
  return JSON.stringify(first) === JSON.stringify(second);
}

/** Precedence: branch override → company configuration → system default, per key. */
export function resolveCashAdvanceSettingLayers(companyRaw: ModuleSettingValues, branchRaw: ModuleSettingValues | null) {
  const company = parseLayer(companyRaw);
  const branch = parseLayer(branchRaw);
  const companyEffective = {
    ...DefaultCashAdvanceSettings,
    ...company,
    allowedRefundDocumentTypes: [...(company.allowedRefundDocumentTypes ?? DefaultCashAdvanceSettings.allowedRefundDocumentTypes)],
  };
  const effective: CashAdvanceSettings = { ...companyEffective, ...branch };
  const sources = SettingKeys.map((key) => ({
    key,
    source: key in branch ? 'BRANCH' : key in company ? 'COMPANY' : 'SYSTEM',
  }));
  return { effective, companyEffective, sources };
}

@Injectable()
export class CashAdvanceSettingsService implements OnModuleInit {
  constructor(
    private readonly books: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly moduleSettings: ModuleSettingsService,
  ) {}

  onModuleInit() {
    this.moduleSettings.registerContributor('cashAdvance', (companyId, branchUnitId) => this.getCashAdvanceSettings(companyId, branchUnitId));
  }

  /** Effective settings the backend enforces for a company or branch. */
  async getCashAdvanceSettings(companyId: number, branchUnitId?: number | null, client?: ModuleSettingClient): Promise<CashAdvanceSettings> {
    const layers = await this.moduleSettings.readLayers(companyId, branchUnitId, CashAdvanceSettingsModuleCode, client);
    return resolveCashAdvanceSettingLayers(layers.company, layers.branch).effective;
  }

  async getLayers(user: AuthUser, requestedBranchUnitId?: string | number | null) {
    const companyId = await this.authorize(user);
    const branchUnitId = await this.resolveScope(companyId, requestedBranchUnitId);
    return this.buildLayers(companyId, branchUnitId);
  }

  async saveCashAdvanceSettings(user: AuthUser, dto: SaveCashAdvanceSettingsDto) {
    const companyId = await this.authorize(user);
    const branchUnitId = await this.resolveScope(companyId, dto.branchUnitId);
    const layers = await this.moduleSettings.readLayers(companyId, branchUnitId, CashAdvanceSettingsModuleCode);
    const { effective: current, companyEffective } = resolveCashAdvanceSettingLayers(layers.company, layers.branch);
    const next = this.applyChanges(current, dto);
    if (branchUnitId !== null && dto.employeePayableAccountId !== undefined && dto.employeePayableAccountId !== companyEffective.employeePayableAccountId)
      throw new BadRequestException('Employee Payable Account is a company setting; save it without selecting a branch.');
    if (dto.employeePayableAccountId) await this.assertPostingAccount(companyId, dto.employeePayableAccountId);

    if (branchUnitId === null) {
      await this.moduleSettings.writeLayer(companyId, null, CashAdvanceSettingsModuleCode, next, user.id);
    } else {
      // A branch stores only what differs from the company, so later company changes still reach it.
      const overrides = Object.fromEntries(SettingKeys.filter((key) => !sameValue(next[key], companyEffective[key])).map((key) => [key, next[key]]));
      if (Object.keys(overrides).length) {
        await this.moduleSettings.writeLayer(companyId, branchUnitId, CashAdvanceSettingsModuleCode, overrides, user.id);
      } else {
        await this.moduleSettings.removeBranchLayer(companyId, branchUnitId, CashAdvanceSettingsModuleCode);
      }
    }

    const changedKeys = SettingKeys.filter((key) => !sameValue(next[key], current[key]));
    await this.audit(user, companyId, branchUnitId, 'UPDATE_SETTINGS', 'Cash Advance settings were saved.', {
      branchUnitId,
      changes: JSON.stringify(Object.fromEntries(changedKeys.map((key) => [key, { from: current[key], to: next[key] }]))),
    });
    const saved = await this.buildLayers(companyId, branchUnitId);
    return { cashAdvance: saved.effective, layers: saved };
  }

  /** Removes a branch override so the branch inherits every company value again. */
  async resetBranchOverrides(user: AuthUser, requestedBranchUnitId: string) {
    const companyId = await this.authorize(user);
    const branchUnitId = await this.resolveScope(companyId, requestedBranchUnitId);
    if (branchUnitId === null) throw new BadRequestException('Select a branch to reset.');
    await this.moduleSettings.removeBranchLayer(companyId, branchUnitId, CashAdvanceSettingsModuleCode);
    await this.audit(user, companyId, branchUnitId, 'RESET_BRANCH_SETTINGS', 'Cash Advance branch settings were reset to the company values.', {
      branchUnitId,
    });
    const saved = await this.buildLayers(companyId, branchUnitId);
    return { cashAdvance: saved.effective, layers: saved };
  }

  async listEmployeeLimits(user: AuthUser) {
    const companyId = await this.authorize(user);
    const records = await this.books.persistence.party.findMany({
      where: { companyId, deletedAt: null, status: PartyStatus.ACTIVE, partyTypes: { has: 'EMPLOYEE' } },
      select: { id: true, partyCodeNo: true, partyName: true, firstName: true, middleName: true, lastName: true, suffixName: true, cashAdvanceLimit: true },
      orderBy: { partyName: 'asc' },
    });
    return { records: records.map(employeeLimitResponse).sort((first, second) => first.name.localeCompare(second.name)) };
  }

  async saveEmployeeLimit(user: AuthUser, id: string, limit: number | null) {
    const companyId = await this.authorize(user);
    const employee = await this.books.persistence.party.findFirst({
      where: { id: parsePositiveBigIntId(id, 'Employee ID'), companyId, deletedAt: null, partyTypes: { has: 'EMPLOYEE' } },
    });
    if (!employee) throw new BadRequestException('Employee was not found.');
    const saved = await this.books.persistence.party.update({
      where: { id: employee.id },
      data: { cashAdvanceLimit: limit === null ? null : new Prisma.Decimal(limit) },
    });
    await this.audit(user, companyId, null, 'UPDATE_EMPLOYEE_LIMIT', `Cash Advance limit of ${saved.partyCodeNo} was saved.`, {
      partyId: saved.id.toString(),
      from: employee.cashAdvanceLimit?.toFixed(2) ?? null,
      to: saved.cashAdvanceLimit?.toFixed(2) ?? null,
    });
    return { record: employeeLimitResponse(saved) };
  }

  private applyChanges(current: CashAdvanceSettings, dto: SaveCashAdvanceSettingsDto): CashAdvanceSettings {
    const next = { ...current, allowedRefundDocumentTypes: [...current.allowedRefundDocumentTypes] };
    for (const key of SettingKeys) {
      const value = (dto as Partial<Record<SettingKey, unknown>>)[key];
      if (value !== undefined) (next as Record<SettingKey, unknown>)[key] = value;
    }
    // Older clients send only calendar days; keep hours in step when hours were not sent.
    if (dto.defaultLiquidationHours === undefined && dto.defaultLiquidationDueDays != null && dto.defaultLiquidationDueDays >= 1) {
      next.defaultLiquidationHours = dto.defaultLiquidationDueDays * 24;
    }
    if (dto.allowedRefundDocumentTypes) next.allowedRefundDocumentTypes = [...new Set(dto.allowedRefundDocumentTypes)];
    return next;
  }

  private async buildLayers(companyId: number, branchUnitId: number | null) {
    const layers = await this.moduleSettings.readLayers(companyId, branchUnitId, CashAdvanceSettingsModuleCode);
    const { effective, companyEffective, sources } = resolveCashAdvanceSettingLayers(layers.company, layers.branch);
    return { branchUnitId, effective, defaults: { ...DefaultCashAdvanceSettings }, company: companyEffective, sources };
  }

  /** One permission (`CA_SETTINGS:update`) grants viewing, editing and saving; Admin/Super Admin keep their bypass. */
  private async authorize(user: AuthUser) {
    if (!user.companyId) throw new BadRequestException('Select an active company first.');
    const companyId = user.companyId;
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      CashAdvanceSettingsPermissionCode,
      PermissionAction.UPDATE,
      'You do not have permission to manage Cash Advance Settings.',
    );
    return companyId;
  }

  private async assertPostingAccount(companyId: number, accountId: string) {
    const account = await this.books.persistence.chartAccount.findFirst({
      where: { id: parsePositiveBigIntId(accountId, 'Employee Payable Account ID'), companyId, status: 'ACTIVE', deletedAt: null, isPostingAccount: true },
      select: { id: true },
    });
    if (!account) throw new BadRequestException('Select an active posting Employee Payable Account in this company.');
  }

  private async resolveScope(companyId: number, requestedBranchUnitId?: string | number | null) {
    if (requestedBranchUnitId === undefined || requestedBranchUnitId === null || requestedBranchUnitId === '') return null;
    const branchUnitId = Number(requestedBranchUnitId);
    await this.moduleSettings.assertBranch(companyId, branchUnitId);
    return branchUnitId;
  }

  private audit(user: AuthUser, companyId: number, branchUnitId: number | null, action: string, description: string, details: AuditLogDetails) {
    return writeModuleAuditEvent(
      this.core,
      { module: 'Cash Advance Settings', entityType: 'ModuleSetting:CA' },
      { user, companyId, recordId: branchUnitId ?? 'company', transNo: 'CA', action, description, details },
    );
  }
}

function employeeLimitResponse(
  record: Pick<
    Prisma.PartyGetPayload<object>,
    'id' | 'partyCodeNo' | 'partyName' | 'firstName' | 'middleName' | 'lastName' | 'suffixName' | 'cashAdvanceLimit'
  >,
) {
  const fullName = [record.firstName, record.middleName, record.lastName, record.suffixName]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(' ');
  return {
    id: record.id.toString(),
    code: record.partyCodeNo,
    name: fullName || record.partyName?.trim() || record.partyCodeNo,
    limit: record.cashAdvanceLimit?.toNumber() ?? null,
  };
}
