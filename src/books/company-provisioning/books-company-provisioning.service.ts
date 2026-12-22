import { BadRequestException, ConflictException, Injectable, Optional } from '@nestjs/common';
import { PartyClassification, PartyStatus, PartyType, Prisma, TransactionNumberInputMode, TransactionNumberStatus } from '#gr8neo/prisma/books';
import { BooksPrismaService } from '../../prisma/books-prisma.service';
import { PartyTransactionModuleCode } from '../parties/constants/parties.constants';
import { syncCompanyParty } from '../parties/seed/company-party.seed';
import { ensureUserParty } from '../parties/seed/user-party.seed';
import { findPartyAccountingAccountOptions } from '../parties/utils/party-accounting-account.util';
import { seedCompanyCashAdvanceTypeDefaults } from '../financial-setup/cash-advance-types/seed/cash-advance-type.seed';
import { seedCompanyChartAccountDefaults } from '../financial-setup/chart-of-accounts/seed/chart-of-accounts.seed';
import { seedCompanyCollectionTypes } from '../financial-setup/collection-types/seed/collection-types.seed';
import { seedCompanyCreditDebitTypesDefaults } from '../financial-setup/credit-debit-types/seed/credit-debit-types.seed';
import { seedCompanyDisbursementTypes } from '../financial-setup/disbursement-types/seed/disbursement-types.seed';
import { seedCompanyDiscountsDefaults } from '../financial-setup/discounts/seed/discounts.seed';
import { seedCompanyItemCategoryDefaults } from '../item-management/item-category/seed/item-category.seed';
import { seedCompanyItemVariationDefaults } from '../item-management/item-variations/seed/item-variations.seed';
import { seedCompanyPaymentMethodsDefaults } from '../financial-setup/payment-methods/seed/payment-methods.seed';
import { seedCompanyResponsibilityCenterDefaults } from '../financial-setup/responsibility-centers/seed/responsibility-center.seed';
import { seedCompanyServicesDefaults } from '../financial-setup/services/seed/services.seed';
import { seedCompanyPaymentTermsDefaults } from '../financial-setup/payment-terms/seed/payment-terms.seed';
import { seedCompanyUnitOfMeasurementDefaults } from '../item-management/unit-of-measurement/seed/unit-of-measurement.seed';
import { seedCompanyWarehouseMaintenanceDefaults } from '../warehouse-management/warehouses/seed/warehouse-maintenance.seed';
import {
  findTransactionNumberForCompanyBranch,
  referenceReader,
  resolveTransactionNumberForCompanyBranch,
  TransactionNumberReferences,
} from '../system-administration/transaction-number-sequences/transaction-number-sequence.helper';

import { CoreLookupService } from '../../core/access/core-lookup.service';

export type BooksProvisioningResult = { success: true } | { success: false; error: unknown };

type CompanyPartyProfile = Parameters<typeof syncCompanyParty>[1];

export interface WorkspaceUserPartyAssignment {
  companyId: number;
  unitIds: number[];
  /** Not accepted yet: the party stays pending until the person accepts. */
  isInvitation?: boolean;
}

export interface WorkspaceUserPartySelection {
  companyId: number;
  partyId?: string;
  partyCodeNo?: string;
}

@Injectable()
export class BooksCompanyProvisioningService {
  constructor(
    @Optional() private readonly booksPrismaProvider?: BooksPrismaService,
    @Optional() private readonly core?: CoreLookupService,
  ) {}

  private getBooksClient(client?: unknown) {
    if (client && typeof client === 'object' && ('party' in client || 'transactionNumberSequence' in client)) {
      return client as Prisma.TransactionClient;
    }
    return (this.booksPrismaProvider?.persistence ?? client) as Prisma.TransactionClient;
  }

  private getNumberingReferences(callerTx?: unknown): TransactionNumberReferences | undefined {
    if (callerTx && typeof callerTx === 'object' && 'companyUnit' in callerTx && 'module' in callerTx) {
      return referenceReader(callerTx as any);
    }
    return this.core?.numberingReferences();
  }

  private async getUserProfile(callerTx: unknown, userId: number): Promise<{ name: string; email: string; contactNumber: string | null } | null> {
    if (callerTx && typeof callerTx === 'object' && 'user' in callerTx) {
      const user = await (callerTx as any).user.findUnique({
        where: { id: userId },
        select: { name: true, email: true, contactNumber: true },
      });
      if (user) return user;
    }
    if (this.core) {
      const user = await this.core.findUniqueUser({
        where: { id: userId },
        select: { name: true, email: true, contactNumber: true },
      });
      if (user) return user;
    }
    return null;
  }

  async syncCompanyProfile(tx: unknown, company: CompanyPartyProfile): Promise<BooksProvisioningResult> {
    const db = this.getBooksClient(tx);
    const references = this.getNumberingReferences(tx);
    return this.runProvisioning(() => syncCompanyParty(db, company, undefined, references));
  }

  /** Run the Books company setup in the caller's existing Prisma transaction. */
  async initializeCompany(tx: unknown, input: { company: CompanyPartyProfile; userId: number; headOfficeId: number }): Promise<BooksProvisioningResult> {
    const db = this.getBooksClient(tx);
    const references = this.getNumberingReferences(tx);
    const userProfile = await this.getUserProfile(tx, input.userId);
    return this.runProvisioning(async () => {
      await syncCompanyParty(db, input.company, input.headOfficeId, references);

      // Create posting accounts and Disbursement Types before Cash Advance Types.
      await seedCompanyPaymentTermsDefaults(db, input.company.id);
      await seedCompanyItemVariationDefaults(db, input.company.id);
      await seedCompanyUnitOfMeasurementDefaults(db, input.company.id);
      await seedCompanyPaymentMethodsDefaults(db, input.company.id);
      await seedCompanyChartAccountDefaults(db, input.company.id);
      await seedCompanyServicesDefaults(db, input.company.id);
      await seedCompanyCreditDebitTypesDefaults(db, input.company.id);
      await seedCompanyDisbursementTypes(db, input.company.id);
      await seedCompanyCashAdvanceTypeDefaults(db, input.company.id);
      await ensureUserParty(db, input.company.id, input.userId, input.headOfficeId, userProfile ?? undefined, references);
      await seedCompanyCollectionTypes(db, input.company.id);
      await seedCompanyItemCategoryDefaults(db, input.company.id);
      await seedCompanyDiscountsDefaults(db, input.company.id);
      await seedCompanyResponsibilityCenterDefaults(db, input.company.id);
      await seedCompanyWarehouseMaintenanceDefaults(db, input.company.id, input.headOfficeId);
    });
  }

  /** Synchronize Books employee parties within the Core caller's transaction. */
  async syncWorkspaceUserParties(
    tx: unknown,
    input: {
      userId: number;
      name: string;
      email: string;
      contactNumber?: string | null;
      pendingVerification?: boolean;
      assignments: WorkspaceUserPartyAssignment[];
      partySelections?: WorkspaceUserPartySelection[];
    },
  ): Promise<BooksProvisioningResult> {
    const db = this.getBooksClient(tx);
    const references = this.getNumberingReferences(tx);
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
        const isPending = Boolean(input.pendingVerification || assignment.isInvitation);
        const linked = await db.party.findFirst({ where: { companyId, userId: input.userId, deletedAt: null } });
        const selectedId = requested.get(companyId)?.partyId;
        const { defaultAccounts } = await findPartyAccountingAccountOptions(db, companyId);
        const employeePayableDisbursementTypeId = defaultAccounts.employeePayableAccount ? BigInt(defaultAccounts.employeePayableAccount) : null;

        if (selectedId) {
          const selected = await db.party.findFirst({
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
            if (linked.pendingUserVerification) {
              await db.party.delete({ where: { id: linked.id } });
            } else {
              await db.party.update({ where: { id: linked.id }, data: { userId: null } });
            }
          }
          const result = await db.party.updateMany({
            where: { id: selected.id, companyId, deletedAt: null, OR: [{ userId: null }, { userId: input.userId }] },
            data: {
              userId: input.userId,
              partyTypes: [...new Set([...selected.partyTypes, PartyType.EMPLOYEE])],
              employeePayableDisbursementTypeId: selected.employeePayableDisbursementTypeId ?? employeePayableDisbursementTypeId,
            },
          });
          if (result.count !== 1) {
            throw new ConflictException('Selected party was linked to another user. Choose another party.');
          }
          continue;
        }

        if (linked) {
          if (linked.pendingUserVerification) {
            const nameParts = input.name.trim().split(/\s+/);
            const lastName = nameParts.length > 1 ? nameParts.pop()! : null;
            await db.party.update({
              where: { id: linked.id },
              data: {
                firstName: nameParts.join(' '),
                lastName,
                email: input.email.trim().toLowerCase(),
                contactNo: input.contactNumber?.trim() || null,
                ...(!isPending ? { status: PartyStatus.ACTIVE, pendingUserVerification: false } : {}),
              },
            });
          }
          if (!linked.employeePayableDisbursementTypeId && employeePayableDisbursementTypeId) {
            await db.party.update({
              where: { id: linked.id },
              data: {
                employeePayableDisbursementTypeId: linked.employeePayableDisbursementTypeId ?? employeePayableDisbursementTypeId,
              },
            });
          }
          continue;
        }

        const nameParts = input.name.trim().split(/\s+/);
        const lastName = nameParts.length > 1 ? nameParts.pop()! : null;
        const firstName = nameParts.join(' ');
        const numberingSource = await this.resolvePartyNumberingSource(db, companyId, assignment.unitIds[0], references);
        const partyCodeNo = await resolveTransactionNumberForCompanyBranch(
          db,
          {
            branchUnitId: numberingSource.branchUnitId,
            companyId,
            moduleCode: PartyTransactionModuleCode,
            requestedTransactionNumber: requested.get(companyId)?.partyCodeNo,
            isIssued: async (code) =>
              Boolean(
                await db.party.findFirst({
                  where: { companyId, partyCodeNo: { equals: code, mode: 'insensitive' } },
                  select: { id: true },
                }),
              ),
          },
          references,
        );
        await db.party.create({
          data: {
            companyId,
            userId: input.userId,
            partyCodeNo,
            classification: PartyClassification.INDIVIDUAL,
            partyTypes: [PartyType.EMPLOYEE],
            employeePayableDisbursementTypeId,
            status: isPending ? PartyStatus.INACTIVE : PartyStatus.ACTIVE,
            pendingUserVerification: isPending,
            firstName,
            lastName,
            email: input.email.trim().toLowerCase(),
            contactNo: input.contactNumber?.trim() || null,
          },
        });
      }
    });
  }

  async activateWorkspaceUserParties(userId: number, companyIds?: number[]): Promise<BooksProvisioningResult> {
    const db = this.getBooksClient();
    return this.runProvisioning(async () => {
      await db.party.updateMany({
        where: { userId, ...(companyIds ? { companyId: { in: companyIds } } : {}), pendingUserVerification: true, deletedAt: null },
        data: { status: PartyStatus.ACTIVE, pendingUserVerification: false },
      });
    });
  }

  async deletePendingWorkspaceUserParties(userId: number, companyIds?: number[]): Promise<BooksProvisioningResult> {
    const db = this.getBooksClient();
    return this.runProvisioning(async () => {
      const companyScope = companyIds ? { companyId: { in: companyIds } } : {};
      await db.party.deleteMany({ where: { userId, ...companyScope, pendingUserVerification: true } });
      await db.party.updateMany({ where: { userId, ...companyScope }, data: { userId: null } });
    });
  }

  async resolveWorkspaceUserPartyNumberingSource(tx: unknown, companyId: number, branchUnitId: number) {
    const db = this.getBooksClient(tx);
    const references = this.getNumberingReferences(tx);
    return this.resolvePartyNumberingSource(db, companyId, branchUnitId, references);
  }

  async cleanupProvisionedCompany(companyId: number): Promise<void> {
    const db = this.getBooksClient();
    if (!db) return;
    try {
      const client = db as any;
      if (typeof client.$transaction === 'function') {
        await client.$transaction(async (tx: any) => {
          await tx.partyAddress?.deleteMany?.({ where: { party: { companyId } } });
          await tx.party?.deleteMany?.({ where: { companyId } });
          await tx.bankAccount?.deleteMany?.({ where: { companyId } });
          await tx.itemCategory?.deleteMany?.({ where: { companyId } });
          await tx.discount?.deleteMany?.({ where: { companyId } });
          await tx.creditDebitType?.deleteMany?.({ where: { companyId } });
          await tx.serviceMaintenance?.deleteMany?.({ where: { companyId } });
          await tx.paymentType?.deleteMany?.({ where: { companyId } });
          await tx.responsibilityCenter?.deleteMany?.({ where: { companyId } });
          await tx.warehouseStorage?.deleteMany?.({ where: { companyId } });
          await tx.warehouseBranch?.deleteMany?.({ where: { warehouse: { companyId } } });
          await tx.warehouse?.deleteMany?.({ where: { companyId } });
          await tx.unitOfMeasurement?.deleteMany?.({ where: { companyId } });
          await tx.itemAttributeValue?.deleteMany?.({ where: { itemAttribute: { companyId } } });
          await tx.itemAttribute?.deleteMany?.({ where: { companyId } });
          await tx.term?.deleteMany?.({ where: { companyId } });
          await tx.cashAdvanceType?.deleteMany?.({ where: { companyId } });
          await tx.defaultAccount?.deleteMany?.({ where: { companyId } });
          await tx.chartAccount?.updateMany?.({ where: { companyId }, data: { parentAccountId: null } });
          await tx.chartAccount?.deleteMany?.({ where: { companyId } });
        });
      }
    } catch {
      // Best-effort cleanup
    }
  }

  private async runProvisioning(operation: () => Promise<void>): Promise<BooksProvisioningResult> {
    try {
      await operation();
      return { success: true };
    } catch (error) {
      return { success: false, error };
    }
  }

  private async resolvePartyNumberingSource(tx: Prisma.TransactionClient, companyId: number, branchUnitId: number, references?: TransactionNumberReferences) {
    const refs = references ?? this.getNumberingReferences();
    const branchSetup = await findTransactionNumberForCompanyBranch(tx, { branchUnitId, companyId, moduleCode: PartyTransactionModuleCode }, refs);
    if (branchSetup) {
      return { branchUnitId, inputMode: branchSetup.inputMode };
    }

    if (refs) {
      const module = await refs.module(PartyTransactionModuleCode);
      if (module) {
        const companySetup = await tx.transactionNumberSequence.findFirst({
          where: {
            moduleId: module.id,
            status: TransactionNumberStatus.ACTIVE,
          },
          select: { branchUnitId: true, inputMode: true },
          orderBy: { branchUnitId: 'asc' },
        });
        if (companySetup) {
          return {
            branchUnitId: companySetup.branchUnitId,
            inputMode: companySetup.inputMode ?? TransactionNumberInputMode.AUTO,
          };
        }
      }
    } else {
      const companySetup = await (tx as any).transactionNumberSequence?.findFirst?.({
        where: {
          status: TransactionNumberStatus.ACTIVE,
        },
        select: { branchUnitId: true, inputMode: true },
        orderBy: { branchUnitId: 'asc' },
      });
      if (companySetup) {
        return {
          branchUnitId: companySetup.branchUnitId,
          inputMode: companySetup.inputMode ?? TransactionNumberInputMode.AUTO,
        };
      }
    }

    return {
      branchUnitId,
      inputMode: TransactionNumberInputMode.AUTO,
    };
  }
}
