import { BadRequestException, Injectable } from '@nestjs/common';
import { PartyStatus, Prisma } from '#gr8neo/prisma/books';
import { CompanyUnitType } from '#gr8neo/prisma/core';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { EntitlementService } from '../../../common/access/entitlements/entitlement.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import {
  CashAdvanceRefundDocumentTypes,
  SaveCashAdvanceSettingsDto,
  type CashAdvanceJvReleaseMode,
  type CashAdvanceRefundDocumentType,
  type CashAdvanceRequestPolicy,
  type CashAdvanceLimitSource,
} from './save-cash-advance-settings.dto';
import { SaveSalesInvoiceSettingsDto } from './save-sales-invoice-settings.dto';

export const DefaultSalesInvoiceSettings = {
  allowTermsOverride: false,
  vatRegistered: true,
  pricesVatInclusive: false,
  allowManualDiscounts: false,
  maxLineDiscountPercent: 0,
};

export type SalesInvoiceSettings = {
  // Users may change the payment terms defaulted from the linked Delivery Receipt or customer.
  allowTermsOverride: boolean;
  // Non-VAT companies charge no output VAT on any Sales Invoice line.
  vatRegistered: boolean;
  // Default VAT treatment of selling prices when the customer has no 'Inclusive' tax treatment.
  pricesVatInclusive: boolean;
  // Off: a line discount must come from Discount Maintenance (or the Sales Order line copied through a DR).
  allowManualDiscounts: boolean;
  // Highest line discount as % of the line gross; 0 means no limit.
  maxLineDiscountPercent: number;
};
import { SavePurchaseRequestSettingsDto } from './save-purchase-request-settings.dto';

export const DefaultCashAdvanceSettings = {
  defaultDueDateBasis: 'CASH_RELEASE' as const,
  requestPolicy: 'WITHIN_LIMIT' as CashAdvanceRequestPolicy,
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
  journalVoucherReleaseMode: 'COMBINED' as const,
  dueOffset: 24,
  dueOffsetUnit: 'HOURS' as const,
  defaultLiquidationDueDays: 7,
  defaultLiquidationHours: 48,
  allowLiquidationTermOverride: false,
  defaultLimit: null as number | null,
  limitSource: null as CashAdvanceLimitSource | null,
  allowPartyLimitOverride: true,
  allowConcurrentRequests: false,
  allowMultipleRefundDestinations: false,
  allowedRefundDocumentTypes: ['AR'] as CashAdvanceRefundDocumentType[],
};

export type CashAdvanceSettings = {
  defaultDueDateBasis: 'CASH_RELEASE' | 'ACTUAL_ARRIVAL' | 'ACTIVITY_COMPLETION';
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
  defaultLimit: number | null;
  limitSource: CashAdvanceLimitSource | null;
  allowPartyLimitOverride: boolean;
  allowConcurrentRequests: boolean;
  allowMultipleRefundDestinations: boolean;
  allowedRefundDocumentTypes: CashAdvanceRefundDocumentType[];
};

export const DefaultPurchaseRequestSettings = {
  allowRequestorOverride: false,
};

export type PurchaseRequestSettings = {
  // When false, the Requestor is always the signed-in user's employee record.
  allowRequestorOverride: boolean;
};

@Injectable()
export class ModuleSettingsService {
  constructor(
    private readonly books: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly entitlements: EntitlementService,
  ) {}

  private get companySettings() {
    return this.books.persistence.moduleSetting;
  }

  async listEmployeeLimits(user: AuthUser) {
    const companyId = this.getCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const records = await this.books.persistence.party.findMany({
      where: { companyId, deletedAt: null, status: PartyStatus.ACTIVE, partyTypes: { has: 'EMPLOYEE' } },
      select: { id: true, partyCodeNo: true, partyName: true, firstName: true, middleName: true, lastName: true, suffixName: true, cashAdvanceLimit: true },
      orderBy: { partyName: 'asc' },
    });
    return { records: records.map(employeeLimitResponse).sort((first, second) => first.name.localeCompare(second.name)) };
  }

  async saveEmployeeLimit(user: AuthUser, id: string, limit: number | null) {
    const companyId = this.getCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'MS', PermissionAction.UPDATE, 'You do not have permission to update Module Settings.');
    const employee = await this.books.persistence.party.findFirst({
      where: { id: parsePositiveBigIntId(id, 'Employee ID'), companyId, deletedAt: null, partyTypes: { has: 'EMPLOYEE' } },
    });
    if (!employee) throw new BadRequestException('Employee was not found.');
    const saved = await this.books.persistence.party.update({
      where: { id: employee.id },
      data: { cashAdvanceLimit: limit === null ? null : new Prisma.Decimal(limit) },
    });
    return { record: employeeLimitResponse(saved) };
  }

  async list(user: AuthUser, requestedBranchUnitId?: string) {
    const companyId = this.getCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    const branchUnitId = requestedBranchUnitId ? Number(requestedBranchUnitId) : null;
    if (branchUnitId !== null) await this.assertBranch(companyId, branchUnitId);
    const subscribedModuleCodes = (await this.entitlements.getCompanyAllowedModules(companyId)).map((module) => module.code);
    const modules = await this.core.findManyModules({
      where: { isActive: true, code: { in: subscribedModuleCodes } },
      orderBy: [{ name: 'asc' }, { code: 'asc' }],
      select: { code: true, name: true, description: true },
    });
    const branches = await this.core.findManyCompanyUnits({
      where: {
        companyId,
        isActive: true,
        type: { in: [CompanyUnitType.HEAD_OFFICE, CompanyUnitType.BRANCH, CompanyUnitType.SATELLITE] },
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: { id: true, name: true, code: true },
    });
    return {
      modules,
      branches,
      cashAdvance: await this.getCashAdvanceSettings(companyId, branchUnitId),
      salesInvoice: await this.getSalesInvoiceSettings(companyId, branchUnitId),
    };
  }

  async getSalesInvoiceSettings(
    companyId: number,
    branchUnitId?: number | null,
    { moduleSetting }: Pick<Prisma.TransactionClient, 'moduleSetting'> = this.books.persistence,
  ): Promise<SalesInvoiceSettings> {
    const companyWhere = { companyId, branchUnitId: null, moduleCode: 'SI' };
    const [cashAdvance, purchaseRequest] = await Promise.all([
      this.getCashAdvanceSettings(companyId, branchUnitId),
      this.getPurchaseRequestSettings(companyId, branchUnitId),
    ]);
    return { modules, branches, cashAdvance, purchaseRequest };
  }

  async getPurchaseRequestSettings(
    companyId: number,
    branchUnitId?: number | null,
    { moduleSetting }: Pick<Prisma.TransactionClient, 'moduleSetting'> = this.books.persistence,
  ): Promise<PurchaseRequestSettings> {
    const companyWhere = { companyId, branchUnitId: null, moduleCode: 'PR' };
    const branch = branchUnitId ? await moduleSetting.findFirst({ where: { ...companyWhere, branchUnitId } }) : null;
    const companySettings = settingValues((await moduleSetting.findFirst({ where: companyWhere }))?.settings);
    const settings = branch ? { ...companySettings, ...settingValues(branch.settings) } : companySettings;
    return {
      allowTermsOverride: typeof settings.allowTermsOverride === 'boolean' ? settings.allowTermsOverride : DefaultSalesInvoiceSettings.allowTermsOverride,
      vatRegistered: typeof settings.vatRegistered === 'boolean' ? settings.vatRegistered : DefaultSalesInvoiceSettings.vatRegistered,
      pricesVatInclusive: typeof settings.pricesVatInclusive === 'boolean' ? settings.pricesVatInclusive : DefaultSalesInvoiceSettings.pricesVatInclusive,
      allowManualDiscounts:
        typeof settings.allowManualDiscounts === 'boolean' ? settings.allowManualDiscounts : DefaultSalesInvoiceSettings.allowManualDiscounts,
      maxLineDiscountPercent:
        typeof settings.maxLineDiscountPercent === 'number' && settings.maxLineDiscountPercent >= 0 && settings.maxLineDiscountPercent <= 100
          ? settings.maxLineDiscountPercent
          : DefaultSalesInvoiceSettings.maxLineDiscountPercent,
    };
  }

  async saveSalesInvoiceSettings(user: AuthUser, dto: SaveSalesInvoiceSettingsDto) {
      allowRequestorOverride:
        typeof settings.allowRequestorOverride === 'boolean' ? settings.allowRequestorOverride : DefaultPurchaseRequestSettings.allowRequestorOverride,
    };
  }

  async savePurchaseRequestSettings(user: AuthUser, dto: SavePurchaseRequestSettingsDto) {
    const companyId = this.getCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'MS', PermissionAction.UPDATE, 'You do not have permission to update Module Settings.');
    const branchUnitId = dto.branchUnitId ?? null;
    if (branchUnitId !== null) await this.assertBranch(companyId, branchUnitId);
    const current = await this.getSalesInvoiceSettings(companyId, branchUnitId);
    const settings: SalesInvoiceSettings = {
      allowTermsOverride: dto.allowTermsOverride ?? current.allowTermsOverride,
      vatRegistered: dto.vatRegistered ?? current.vatRegistered,
      pricesVatInclusive: dto.pricesVatInclusive ?? current.pricesVatInclusive,
      allowManualDiscounts: dto.allowManualDiscounts ?? current.allowManualDiscounts,
      maxLineDiscountPercent: dto.maxLineDiscountPercent ?? current.maxLineDiscountPercent,
    };
    const existing = await this.companySettings.findFirst({ where: { companyId, branchUnitId, moduleCode: 'SI' }, select: { id: true } });
    if (existing) {
      await this.companySettings.update({ where: { id: existing.id }, data: { settings, updatedByUserId: user.id } });
    } else {
      await this.companySettings.create({ data: { companyId, branchUnitId, moduleCode: 'SI', settings, updatedByUserId: user.id } });
    }
    return { salesInvoice: settings };
    const settings: PurchaseRequestSettings = { allowRequestorOverride: dto.allowRequestorOverride };
    const existing = await this.companySettings.findFirst({ where: { companyId, branchUnitId, moduleCode: 'PR' }, select: { id: true } });
    if (existing) {
      await this.companySettings.update({ where: { id: existing.id }, data: { settings, updatedByUserId: user.id } });
    } else {
      await this.companySettings.create({ data: { companyId, branchUnitId, moduleCode: 'PR', settings, updatedByUserId: user.id } });
    }
    return { purchaseRequest: settings };
  }

  async getCashAdvanceSettings(
    companyId: number,
    branchUnitId?: number | null,
    { moduleSetting }: Pick<Prisma.TransactionClient, 'moduleSetting'> = this.books.persistence,
  ): Promise<CashAdvanceSettings> {
    const companyWhere = { companyId, branchUnitId: null, moduleCode: 'CA' };
    const branch = branchUnitId ? await moduleSetting.findFirst({ where: { ...companyWhere, branchUnitId } }) : null;
    const companySettings = settingValues((await moduleSetting.findFirst({ where: companyWhere }))?.settings);
    const settings = branch ? { ...companySettings, ...settingValues(branch.settings) } : companySettings;
    return {
      defaultDueDateBasis:
        settings.defaultDueDateBasis === 'ACTUAL_ARRIVAL' || settings.defaultDueDateBasis === 'ACTIVITY_COMPLETION'
          ? settings.defaultDueDateBasis
          : 'CASH_RELEASE',
      requestPolicy:
        typeof settings.requestPolicy === 'string' && ['BLOCK_ANY', 'BLOCK_OVERDUE', 'SPECIAL_APPROVAL', 'WITHIN_LIMIT'].includes(settings.requestPolicy)
          ? (settings.requestPolicy as CashAdvanceRequestPolicy)
          : DefaultCashAdvanceSettings.requestPolicy,
      allowPartialReturns: typeof settings.allowPartialReturns === 'boolean' ? settings.allowPartialReturns : true,
      allowExcessReimbursement: typeof settings.allowExcessReimbursement === 'boolean' ? settings.allowExcessReimbursement : true,
      allowMultipleLiquidationJvs: typeof settings.allowMultipleLiquidationJvs === 'boolean' ? settings.allowMultipleLiquidationJvs : true,
      autoSalaryDeduction: settings.autoSalaryDeduction === true,
      reminderEnabled: settings.reminderEnabled === true,
      reminderDaysBefore:
        typeof settings.reminderDaysBefore === 'number' &&
        Number.isInteger(settings.reminderDaysBefore) &&
        settings.reminderDaysBefore >= 1 &&
        settings.reminderDaysBefore <= 365
          ? settings.reminderDaysBefore
          : 2,
      overdueAlertsEnabled: settings.overdueAlertsEnabled === true,
      useBusinessHours: settings.useBusinessHours === true,
      approvalAmountEnabled: settings.approvalAmountEnabled === true,
      autoCloseEnabled: typeof settings.autoCloseEnabled === 'boolean' ? settings.autoCloseEnabled : DefaultCashAdvanceSettings.autoCloseEnabled,
      journalVoucherReleaseMode: settings.journalVoucherReleaseMode === 'SEPARATE' ? 'SEPARATE' : 'COMBINED',
      dueOffset:
        typeof settings.dueOffset === 'number' && Number.isInteger(settings.dueOffset) && settings.dueOffset > 0 && settings.dueOffset <= 8760
          ? settings.dueOffset
          : DefaultCashAdvanceSettings.dueOffset,
      dueOffsetUnit: settings.dueOffsetUnit === 'DAYS' ? 'DAYS' : 'HOURS',
      defaultLiquidationDueDays:
        typeof settings.defaultLiquidationDueDays === 'number' &&
        Number.isInteger(settings.defaultLiquidationDueDays) &&
        settings.defaultLiquidationDueDays >= 0 &&
        settings.defaultLiquidationDueDays <= 3650
          ? settings.defaultLiquidationDueDays
          : DefaultCashAdvanceSettings.defaultLiquidationDueDays,
      defaultLiquidationHours: resolveDefaultLiquidationHours(settings),
      allowLiquidationTermOverride:
        typeof settings.allowLiquidationTermOverride === 'boolean'
          ? settings.allowLiquidationTermOverride
          : DefaultCashAdvanceSettings.allowLiquidationTermOverride,
      defaultLimit:
        typeof settings.defaultLimit === 'number' && Number.isFinite(settings.defaultLimit) && settings.defaultLimit >= 0 ? settings.defaultLimit : null,
      limitSource: settings.limitSource === 'TYPE' || settings.limitSource === 'EMPLOYEE' ? settings.limitSource : null,
      allowPartyLimitOverride: typeof settings.allowPartyLimitOverride === 'boolean' ? settings.allowPartyLimitOverride : true,
      allowConcurrentRequests:
        typeof settings.allowConcurrentRequests === 'boolean' ? settings.allowConcurrentRequests : DefaultCashAdvanceSettings.allowConcurrentRequests,
      allowMultipleRefundDestinations: typeof settings.allowMultipleRefundDestinations === 'boolean' ? settings.allowMultipleRefundDestinations : false,
      allowedRefundDocumentTypes:
        Array.isArray(settings.allowedRefundDocumentTypes) &&
        settings.allowedRefundDocumentTypes.length > 0 &&
        settings.allowedRefundDocumentTypes.every((type) => CashAdvanceRefundDocumentTypes.some((allowed) => allowed === type))
          ? [...new Set(settings.allowedRefundDocumentTypes as CashAdvanceRefundDocumentType[])]
          : [...DefaultCashAdvanceSettings.allowedRefundDocumentTypes],
    };
  }

  async saveCashAdvanceSettings(user: AuthUser, dto: SaveCashAdvanceSettingsDto) {
    const companyId = this.getCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'MS', PermissionAction.UPDATE, 'You do not have permission to update Module Settings.');
    const branchUnitId = dto.branchUnitId ?? null;
    if (branchUnitId !== null) await this.assertBranch(companyId, branchUnitId);
    const current = await this.getCashAdvanceSettings(companyId, branchUnitId);
    const settings: CashAdvanceSettings = {
      defaultDueDateBasis: dto.defaultDueDateBasis ?? current.defaultDueDateBasis,
      requestPolicy: dto.requestPolicy ?? current?.requestPolicy ?? DefaultCashAdvanceSettings.requestPolicy,
      allowPartialReturns: dto.allowPartialReturns ?? current?.allowPartialReturns ?? true,
      allowExcessReimbursement: dto.allowExcessReimbursement ?? current?.allowExcessReimbursement ?? true,
      allowMultipleLiquidationJvs: dto.allowMultipleLiquidationJvs ?? current?.allowMultipleLiquidationJvs ?? true,
      autoSalaryDeduction: dto.autoSalaryDeduction ?? current?.autoSalaryDeduction ?? false,
      reminderEnabled: dto.reminderEnabled ?? current?.reminderEnabled ?? false,
      reminderDaysBefore: dto.reminderDaysBefore ?? current?.reminderDaysBefore ?? 2,
      overdueAlertsEnabled: dto.overdueAlertsEnabled ?? current?.overdueAlertsEnabled ?? false,
      useBusinessHours: dto.useBusinessHours ?? current?.useBusinessHours ?? false,
      approvalAmountEnabled: dto.approvalAmountEnabled ?? false,
      autoCloseEnabled: dto.autoCloseEnabled ?? current?.autoCloseEnabled ?? DefaultCashAdvanceSettings.autoCloseEnabled,
      journalVoucherReleaseMode: dto.journalVoucherReleaseMode ?? current?.journalVoucherReleaseMode ?? DefaultCashAdvanceSettings.journalVoucherReleaseMode,
      dueOffset: dto.dueOffset,
      dueOffsetUnit: dto.dueOffsetUnit,
      defaultLiquidationDueDays: dto.defaultLiquidationDueDays ?? DefaultCashAdvanceSettings.defaultLiquidationDueDays,
      defaultLiquidationHours:
        dto.defaultLiquidationHours ?? (dto.defaultLiquidationDueDays != null ? dto.defaultLiquidationDueDays * 24 : current.defaultLiquidationHours),
      allowLiquidationTermOverride: dto.allowLiquidationTermOverride ?? DefaultCashAdvanceSettings.allowLiquidationTermOverride,
      defaultLimit: dto.defaultLimit ?? null,
      limitSource: dto.limitSource ?? current.limitSource,
      allowPartyLimitOverride: dto.allowPartyLimitOverride,
      allowConcurrentRequests: dto.allowConcurrentRequests,
      allowMultipleRefundDestinations: dto.allowMultipleRefundDestinations ?? false,
      allowedRefundDocumentTypes:
        dto.allowedRefundDocumentTypes ?? current?.allowedRefundDocumentTypes ?? DefaultCashAdvanceSettings.allowedRefundDocumentTypes,
    };
    const existing = await this.companySettings.findFirst({ where: { companyId, branchUnitId, moduleCode: 'CA' }, select: { id: true } });
    if (existing) {
      await this.companySettings.update({ where: { id: existing.id }, data: { settings, updatedByUserId: user.id } });
    } else {
      await this.companySettings.create({ data: { companyId, branchUnitId, moduleCode: 'CA', settings, updatedByUserId: user.id } });
    }
    return { cashAdvance: settings };
  }

  private async assertBranch(companyId: number, branchUnitId: number): Promise<void> {
    if (!Number.isSafeInteger(branchUnitId) || branchUnitId < 1) throw new BadRequestException('Select an active branch.');
    const branch = await this.core.findFirstCompanyUnit({
      where: {
        id: branchUnitId,
        companyId,
        isActive: true,
        type: { in: [CompanyUnitType.HEAD_OFFICE, CompanyUnitType.BRANCH, CompanyUnitType.SATELLITE] },
      },
      select: { id: true },
    });
    if (!branch) throw new BadRequestException('Select an active branch.');
  }

  private getCompanyId(user: AuthUser): number {
    if (!user.companyId) throw new BadRequestException('Select an active company first.');
    return user.companyId;
  }
}

function settingValues(settings?: Prisma.JsonValue) {
  return settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {};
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

// Settings saved before hour-based liquidation only stored calendar days; keep their behavior as elapsed hours.
function resolveDefaultLiquidationHours(settings: Record<string, unknown>): number {
  const hours = settings.defaultLiquidationHours;
  if (typeof hours === 'number' && Number.isInteger(hours) && hours >= 1 && hours <= 8760) return hours;
  const days = settings.defaultLiquidationDueDays;
  if (typeof days === 'number' && Number.isInteger(days) && days >= 1 && days <= 365) return days * 24;
  return DefaultCashAdvanceSettings.defaultLiquidationHours;
}
