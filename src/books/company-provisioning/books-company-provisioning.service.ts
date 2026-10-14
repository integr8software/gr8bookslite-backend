import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { PartyClassification, PartyStatus, PartyType, Prisma, TransactionNumberInputMode, TransactionNumberStatus } from '@prisma/client';
import { PartyTransactionModuleCode } from '../maintenance/party-maintenance/constants/party-maintenance.constants';
import { syncCompanyParty } from '../maintenance/party-maintenance/seed/company-party.seed';
import { ensureUserParty } from '../maintenance/party-maintenance/seed/user-party.seed';
import { findPartyAccountingAccountOptions } from '../maintenance/party-maintenance/utils/party-accounting-account.util';
import { seedCompanyBankAccountDefaults } from '../maintenance/bank-masterfile/seed/bank-masterfile.seed';
import { seedCompanyChartAccountDefaults } from '../maintenance/chart-of-accounts/seed/chart-of-accounts.seed';
import { seedCompanyCollectionTypes } from '../maintenance/collection-type/seed/collection-types.seed';
import { seedCompanyCreditDebitMaintenanceDefaults } from '../maintenance/credit-debit-maintenance/seed/credit-debit-maintenance.seed';
import { seedCompanyDisbursementTypes } from '../maintenance/disbursement-type/seed/disbursement-types.seed';
import { seedCompanyDiscountMaintenanceDefaults } from '../maintenance/discount-maintenance/seed/discount-maintenance.seed';
import { seedCompanyItemCategoryDefaults } from '../maintenance/item-category/seed/item-category.seed';
import { seedCompanyItemVariationDefaults } from '../maintenance/item-variations/seed/item-variations.seed';
import { seedCompanyPaymentTypeMaintenanceDefaults } from '../maintenance/payment-type-maintenance/seed/payment-type-maintenance.seed';
import { seedCompanyResponsibilityCenterDefaults } from '../maintenance/responsibility-center/seed/responsibility-center.seed';
import { seedCompanyServicesMaintenanceDefaults } from '../maintenance/services-maintenance/seed/services-maintenance.seed';
import { seedCompanyTermsMaintenanceDefaults } from '../maintenance/terms-maintenance/seed/terms-maintenance.seed';
import { seedCompanyUnitOfMeasurementDefaults } from '../maintenance/unit-of-measurement/seed/unit-of-measurement.seed';
import { seedCompanyWarehouseMaintenanceDefaults } from '../maintenance/warehouse-maintenance/seed/warehouse-maintenance.seed';
import {
  findTransactionNumberForCompanyBranch,
  resolveTransactionNumberForCompanyBranch,
  type TransactionNumberWriteClient,
} from '../system-administration/transaction-number-sequences/transaction-number-sequence.helper';

export type BooksProvisioningResult = { success: true } | { success: false; error: unknown };

type CompanyPartyProfile = Parameters<typeof syncCompanyParty>[1];

export interface WorkspaceUserPartyAssignment {
  companyId: number;
  unitIds: number[];
}

export interface WorkspaceUserPartySelection {
  companyId: number;
  partyId?: string;
  partyCodeNo?: string;
}

@Injectable()
export class BooksCompanyProvisioningService {
  async syncCompanyProfile(tx: Prisma.TransactionClient, company: CompanyPartyProfile): Promise<BooksProvisioningResult> {
    return this.runProvisioning(() => syncCompanyParty(tx, company));
  }

  /** Run the Books company setup in the caller's existing Prisma transaction. */
  async initializeCompany(
    tx: Prisma.TransactionClient,
    input: { company: CompanyPartyProfile; userId: number; headOfficeId: number },
  ): Promise<BooksProvisioningResult> {
    return this.runProvisioning(async () => {
      await syncCompanyParty(tx, input.company, input.headOfficeId);
      await ensureUserParty(tx, input.company.id, input.userId, input.headOfficeId);

      // Keep the established company initialization order. Some defaults depend on earlier catalogs.
      await seedCompanyTermsMaintenanceDefaults(tx, input.company.id);
      await seedCompanyItemVariationDefaults(tx, input.company.id);
      await seedCompanyUnitOfMeasurementDefaults(tx, input.company.id);
      await seedCompanyPaymentTypeMaintenanceDefaults(tx, input.company.id);
      await seedCompanyChartAccountDefaults(tx, input.company.id);
      await seedCompanyServicesMaintenanceDefaults(tx, input.company.id);
      await seedCompanyCreditDebitMaintenanceDefaults(tx, input.company.id);
      await seedCompanyDisbursementTypes(tx, input.company.id);
      await seedCompanyCollectionTypes(tx, input.company.id);
      await seedCompanyItemCategoryDefaults(tx, input.company.id);
      await seedCompanyDiscountMaintenanceDefaults(tx, input.company.id);
      await seedCompanyResponsibilityCenterDefaults(tx, input.company.id);
      await seedCompanyBankAccountDefaults(tx, input.company.id);
      await seedCompanyWarehouseMaintenanceDefaults(tx, input.company.id);
    });
  }

  /** Synchronize Books employee parties within the Core caller's transaction. */
  async syncWorkspaceUserParties(
    tx: Prisma.TransactionClient,
    input: {
      userId: number;
      name: string;
      email: string;
      contactNumber?: string | null;
      assignments: WorkspaceUserPartyAssignment[];
      partySelections?: WorkspaceUserPartySelection[];
    },
  ): Promise<BooksProvisioningResult> {
    return this.runProvisioning(async () => {
      const companyIds = input.assignments.map(({ companyId }) => companyId);
      const requested = new Map<number, { partyId?: bigint; partyCodeNo?: string }>();
      for (const selection of input.partySelections ?? []) {
        if (!companyIds.includes(selection.companyId) || requested.has(selection.companyId) || (selection.partyId && !/^[1-9]\d*$/.test(selection.partyId))) {
          throw new BadRequestException('Select a valid, unique party for each assigned company.');
        }
        requested.set(selection.companyId, {
          partyId: selection.partyId ? BigInt(selection.partyId) : undefined,
          partyCodeNo: selection.partyCodeNo?.trim(),
        });
      }

      for (const assignment of input.assignments) {
        const { companyId } = assignment;
        const linked = await tx.party.findFirst({ where: { companyId, userId: input.userId, deletedAt: null } });
        const selectedId = requested.get(companyId)?.partyId;
        const { defaultAccounts } = await findPartyAccountingAccountOptions(tx, companyId);
        const employeeAdvanceDisbursementTypeId = defaultAccounts.employeeAdvanceAccount ? BigInt(defaultAccounts.employeeAdvanceAccount) : null;
        const employeePayableAccountId = defaultAccounts.employeePayableAccount ? BigInt(defaultAccounts.employeePayableAccount) : null;

        if (selectedId) {
          const selected = await tx.party.findFirst({
            where: {
              id: selectedId,
              companyId,
              deletedAt: null,
              classification: PartyClassification.INDIVIDUAL,
              OR: [{ userId: null }, { userId: input.userId }],
            },
          });
          if (!selected) {
            throw new BadRequestException('Selected party is unavailable or already linked to another user.');
          }
          if (linked && linked.id !== selected.id) {
            await tx.party.update({ where: { id: linked.id }, data: { userId: null } });
          }
          const result = await tx.party.updateMany({
            where: { id: selected.id, companyId, deletedAt: null, OR: [{ userId: null }, { userId: input.userId }] },
            data: {
              userId: input.userId,
              partyTypes: [...new Set([...selected.partyTypes, PartyType.EMPLOYEE])],
              employeeAdvanceDisbursementTypeId: selected.employeeAdvanceDisbursementTypeId ?? employeeAdvanceDisbursementTypeId,
              employeePayableAccountId: selected.employeePayableAccountId ?? employeePayableAccountId,
            },
          });
          if (result.count !== 1) {
            throw new ConflictException('Selected party was linked to another user. Choose another party.');
          }
          continue;
        }

        if (linked) {
          if (
            (!linked.employeeAdvanceDisbursementTypeId && employeeAdvanceDisbursementTypeId) ||
            (!linked.employeePayableAccountId && employeePayableAccountId)
          ) {
            await tx.party.update({
              where: { id: linked.id },
              data: {
                employeeAdvanceDisbursementTypeId: linked.employeeAdvanceDisbursementTypeId ?? employeeAdvanceDisbursementTypeId,
                employeePayableAccountId: linked.employeePayableAccountId ?? employeePayableAccountId,
              },
            });
          }
          continue;
        }

        const nameParts = input.name.trim().split(/\s+/);
        const lastName = nameParts.length > 1 ? nameParts.pop()! : null;
        const firstName = nameParts.join(' ');
        const numberingSource = await this.resolvePartyNumberingSource(tx, companyId, assignment.unitIds[0]);
        const partyCodeNo = await resolveTransactionNumberForCompanyBranch(tx, {
          branchUnitId: numberingSource.branchUnitId,
          companyId,
          moduleCode: PartyTransactionModuleCode,
          requestedTransactionNumber: requested.get(companyId)?.partyCodeNo,
          isIssued: async (code) =>
            Boolean(
              await tx.party.findFirst({
                where: { companyId, partyCodeNo: { equals: code, mode: 'insensitive' } },
                select: { id: true },
              }),
            ),
        });
        await tx.party.create({
          data: {
            companyId,
            userId: input.userId,
            partyCodeNo,
            classification: PartyClassification.INDIVIDUAL,
            partyTypes: [PartyType.EMPLOYEE],
            employeeAdvanceDisbursementTypeId,
            employeePayableAccountId,
            status: PartyStatus.ACTIVE,
            firstName,
            lastName,
            email: input.email.trim().toLowerCase(),
            contactNo: input.contactNumber?.trim() || null,
          },
        });
      }
    });
  }

  async resolveWorkspaceUserPartyNumberingSource(tx: TransactionNumberWriteClient, companyId: number, branchUnitId: number) {
    return this.resolvePartyNumberingSource(tx, companyId, branchUnitId);
  }

  private async runProvisioning(operation: () => Promise<void>): Promise<BooksProvisioningResult> {
    try {
      await operation();
      return { success: true };
    } catch (error) {
      return { success: false, error };
    }
  }

  private async resolvePartyNumberingSource(tx: TransactionNumberWriteClient, companyId: number, branchUnitId: number) {
    const branchSetup = await findTransactionNumberForCompanyBranch(tx, { branchUnitId, companyId, moduleCode: PartyTransactionModuleCode });
    if (branchSetup) {
      return { branchUnitId, inputMode: branchSetup.inputMode };
    }

    const companySetup = await tx.transactionNumberSequence.findFirst({
      where: {
        branchUnit: { companyId, isActive: true },
        module: { code: PartyTransactionModuleCode, isActive: true },
        status: TransactionNumberStatus.ACTIVE,
      },
      select: { branchUnitId: true, inputMode: true },
      orderBy: { branchUnitId: 'asc' },
    });
    return {
      branchUnitId: companySetup?.branchUnitId ?? branchUnitId,
      inputMode: companySetup?.inputMode ?? TransactionNumberInputMode.AUTO,
    };
  }
}
