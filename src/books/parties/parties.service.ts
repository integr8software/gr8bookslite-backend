import { CoreLookupService } from '../../core/access/core-lookup.service';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ChartAccountStatus, PartyClassification, PartyStatus, PartyType, TransactionNumberInputMode, Prisma } from '#gr8neo/prisma/books';
import { DefaultLimit, DefaultPage } from '../../common/constants/pagination.constant';
import { PermissionAction } from '../../common/enums/permission-action.enum';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { resolveAuditUserNames } from '../../common/utils/audit-user.util';
import { parseOptionalPositiveBigIntId, parsePositiveBigIntId } from '../../common/utils/id.util';
import { BooksPrismaService } from '../../prisma/books-prisma.service';
import { AddressService } from '../../core/address/address.service';
import {
  findTransactionNumberForCompanyBranch,
  resolveTransactionNumberForCompanyBranch,
} from '../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { PartyTransactionModuleCode } from './constants/parties.constants';
import { CreatePartyAddressDto } from './dto/create-party-address.dto';
import { findPartyAccountingAccountOptions } from './utils/party-accounting-account.util';
import { CreatePartyDto } from './dto/create-party.dto';
import { GetPartyListQueryDto } from './dto/get-party-list-query.dto';
import { ImportPartiesDto } from './dto/import-parties.dto';
import { UpdatePartyDto } from './dto/update-party.dto';
import { mapParty } from './mappers/parties.mapper';
import { PartyInclude } from './prisma/party.include';
import { normalizePartyPurchaseTypes } from './utils/party-purchase-type.util';
import { resolvePartyImportAtc } from './utils/party-import-atc.util';
import type { PartyWithDetails } from './types/party-with-details.type';

import { getActiveCompanyId } from '../../common/utils/module-access.util';
import { ensureModuleAction, getModulePermissions } from '../../common/utils/module-permissions.util';
import { throwConflictOnPrismaUniqueError } from '../../common/utils/prisma-error.util';
import { normalizeWhitespace } from '../../common/utils/string-normalization.util';
@Injectable()
export class PartiesService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly addressService: AddressService,
  ) {}

  async findAll(user: AuthUser, query: GetPartyListQueryDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'PM', PermissionAction.VIEW, 'You do not have permission to manage party records.');

    const page = query.page ?? DefaultPage;
    const limit = query.pageSize ?? query.limit ?? DefaultLimit;
    const skip = (page - 1) * limit;
    const where = this.buildListWhere(companyId, query);
    const orderBy = this.buildOrderBy(query);

    const [parties, total, statistics] = await Promise.all([
      this.prisma.party.findMany({
        where,
        include: PartyInclude,
        orderBy,
        skip,
        take: limit,
      }),
      this.prisma.party.count({ where }),
      this.getStatistics(companyId),
    ]);

    return {
      parties: await this.mapPartiesWithAuditUsers(parties),
      totalRows: total,
      statistics,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      permissions: getModulePermissions(user, companyId, 'PM', { includeImport: true, includeCancel: true, includeUncancel: true }),
    };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'PM', PermissionAction.VIEW, 'You do not have permission to manage party records.');
    const party = await this.findPartyOrThrow(companyId, parsePositiveBigIntId(id));

    return {
      party: (await this.mapPartiesWithAuditUsers([party]))[0],
      permissions: getModulePermissions(user, companyId, 'PM', { includeImport: true, includeCancel: true, includeUncancel: true }),
    };
  }

  async create(user: AuthUser, dto: CreatePartyDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'PM', PermissionAction.CREATE, 'You do not have permission to manage party records.');
    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const sequence = await findTransactionNumberForCompanyBranch(
      this.prisma,
      {
        branchUnitId,
        companyId,
        moduleCode: PartyTransactionModuleCode,
      },
      this.core.numberingReferences(),
    );
    const normalized = await this.normalizeCreateDto(companyId, dto, {
      requirePartyCode: sequence?.inputMode === TransactionNumberInputMode.MANUAL,
    });

    try {
      const party = await this.prisma.$transaction(async (tx) => {
        const partyCodeNo = await this.resolvePartyCodeForCreate(tx, {
          branchUnitId,
          companyId,
          dto: normalized,
          isAuto: sequence?.inputMode !== TransactionNumberInputMode.MANUAL,
        });

        const input = { ...normalized, partyCodeNo };

        await this.ensureIdentityAvailable(companyId, input, undefined, tx);

        return tx.party.create({
          data: {
            companyId,
            ...this.toPartyData(input),
            createdByUserId: user.id,
            addresses: {
              create: input.addresses.map((address) => this.toAddressData(address)),
            },
          },
          include: PartyInclude,
        });
      });

      return {
        message: 'Party created successfully.',
        party: (await this.mapPartiesWithAuditUsers([party]))[0],
      };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'A party with this code already exists.');
      throw error;
    }
  }

  async update(user: AuthUser, id: string, dto: UpdatePartyDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'PM', PermissionAction.UPDATE, 'You do not have permission to manage party records.');

    const partyId = parsePositiveBigIntId(id);
    const current = await this.findPartyOrThrow(companyId, partyId);
    if (
      current.isCompanyParty &&
      ((dto.classification !== undefined && dto.classification !== current.classification) ||
        (dto.partyEntityType !== undefined && (dto.partyEntityType?.trim() ?? '') !== (current.partyEntityType?.name ?? '')))
    ) {
      throw new BadRequestException('Change the company party entity type in Workspace Company settings.');
    }
    const merged = this.mergePartyDto(current, dto);
    const normalized = await this.normalizeCreateDto(companyId, merged);

    await this.ensureIdentityAvailable(companyId, normalized, partyId);

    try {
      const party = await this.prisma.$transaction(async (tx) => {
        if (dto.addresses !== undefined) {
          await tx.partyAddress.deleteMany({ where: { partyId } });
        }

        return tx.party.update({
          where: { id: partyId },
          data: {
            ...this.toPartyData(normalized),
            updatedByUserId: user.id,
            ...(dto.addresses !== undefined
              ? {
                  addresses: {
                    create: normalized.addresses.map((address) => this.toAddressData(address)),
                  },
                }
              : {}),
          },
          include: PartyInclude,
        });
      });

      return {
        message: 'Party updated successfully.',
        party: (await this.mapPartiesWithAuditUsers([party]))[0],
      };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'A party with this code already exists.');
      throw error;
    }
  }

  async importParties(user: AuthUser, dto: ImportPartiesDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'PM', PermissionAction.CREATE, 'You do not have permission to manage party records.');

    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId ?? dto.parties[0]?.branchUnitId);
    const sequence = await findTransactionNumberForCompanyBranch(
      this.prisma,
      {
        branchUnitId,
        companyId,
        moduleCode: PartyTransactionModuleCode,
      },
      this.core.numberingReferences(),
    );
    const isManual = sequence?.inputMode === TransactionNumberInputMode.MANUAL;
    // Only while no default exists: once Finish has made one, every employee gets it as usual.
    const deferEmployeePayable =
      Boolean(dto.deferEmployeePayable) && !(await findPartyAccountingAccountOptions(this.prisma, companyId)).defaultAccounts.employeePayableAccount;
    const atcOptions = dto.parties.some((party) => party.atcCode?.trim())
      ? await this.prisma.tax.findMany({
          where: { status: 'ACTIVE', officialAtcCode: { not: null } },
          select: { officialAtcCode: true, taxCode: true, taxAlias: true, atc: true, taxDescription: true, natureOfIncome: true },
        })
      : [];
    const parties = await Promise.all(
      dto.parties.map((party) =>
        this.normalizeCreateDto(
          companyId,
          { ...party, atcCode: resolvePartyImportAtc(party.atcCode, party.classification, atcOptions) || null },
          {
            requirePartyCode: isManual,
            resolveAddressNames: true,
            deferEmployeePayable,
          },
        ),
      ),
    );

    if (isManual) {
      this.ensureNoDuplicateImportIdentities(parties);

      for (const party of parties) {
        await this.ensureIdentityAvailable(companyId, party);
      }
    } else {
      this.ensureNoDuplicateImportNames(parties);
    }

    const createdParties = await this.prisma.$transaction(async (tx) => {
      const ids: bigint[] = [];

      for (const input of parties) {
        const partyCodeNo = isManual
          ? input.partyCodeNo
          : await this.resolvePartyCodeForCreate(tx, {
              branchUnitId,
              companyId,
              dto: input,
              isAuto: true,
            });
        const nextInput = { ...input, partyCodeNo };

        await this.ensureIdentityAvailable(companyId, nextInput, undefined, tx);

        const party = await tx.party.create({
          data: {
            companyId,
            ...this.toPartyData(nextInput),
            createdByUserId: user.id,
            addresses: {
              create: nextInput.addresses.map((address) => this.toAddressData(address)),
            },
          },
          select: { id: true },
        });

        ids.push(party.id);
      }

      return tx.party.findMany({
        where: { id: { in: ids } },
        include: PartyInclude,
        orderBy: [{ partyCodeNo: 'asc' }, { id: 'asc' }],
      });
    });

    return {
      message: `${createdParties.length} party ${createdParties.length === 1 ? 'record' : 'records'} imported successfully.`,
      parties: await this.mapPartiesWithAuditUsers(createdParties),
    };
  }

  private buildListWhere(companyId: number, query: GetPartyListQueryDto): Prisma.PartyWhereInput {
    const search = (query.query ?? query.search)?.trim();

    return {
      companyId,
      deletedAt: null,
      pendingUserVerification: false,
      ...(query.classification ? { classification: query.classification } : {}),
      ...(query.partyType ? { partyTypes: { has: query.partyType } } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(search
        ? {
            OR: [
              { partyCodeNo: { contains: search, mode: 'insensitive' } },
              { partyName: { contains: search, mode: 'insensitive' } },
              { tradeName: { contains: search, mode: 'insensitive' } },
              { firstName: { contains: search, mode: 'insensitive' } },
              { middleName: { contains: search, mode: 'insensitive' } },
              { lastName: { contains: search, mode: 'insensitive' } },
              { tin: { contains: search, mode: 'insensitive' } },
              { contactPerson: { contains: search, mode: 'insensitive' } },
              { email: { contains: search, mode: 'insensitive' } },
              { contactNo: { contains: search, mode: 'insensitive' } },
              { landline: { contains: search, mode: 'insensitive' } },
              {
                addresses: {
                  some: {
                    OR: [
                      {
                        addressLine1: {
                          contains: search,
                          mode: 'insensitive',
                        },
                      },
                      {
                        addressLine2: {
                          contains: search,
                          mode: 'insensitive',
                        },
                      },
                      { barangay: { contains: search, mode: 'insensitive' } },
                      {
                        cityMunicipality: {
                          contains: search,
                          mode: 'insensitive',
                        },
                      },
                      { province: { contains: search, mode: 'insensitive' } },
                      { region: { contains: search, mode: 'insensitive' } },
                    ],
                  },
                },
              },
            ],
          }
        : {}),
    };
  }

  private buildOrderBy(query: GetPartyListQueryDto): Prisma.PartyOrderByWithRelationInput[] {
    const sortDirection = query.sortDirection ?? 'asc';

    switch (query.sortBy) {
      case 'partyCodeNo':
        return [{ partyCodeNo: sortDirection }, { id: 'asc' }];
      case 'classification':
        return [{ classification: sortDirection }, { id: 'asc' }];
      case 'status':
        return [{ status: sortDirection }, { id: 'asc' }];
      case 'createdAt':
        return [{ createdAt: sortDirection }, { id: 'asc' }];
      case 'updatedAt':
        return [{ updatedAt: sortDirection }, { id: 'asc' }];
      case 'partyTypes':
      case 'address':
      case 'name':
      default:
        return [{ partyName: sortDirection }, { lastName: sortDirection }, { firstName: sortDirection }, { partyCodeNo: 'asc' }, { id: 'asc' }];
    }
  }

  private async getStatistics(companyId: number) {
    const [groups, partyTypes] = await Promise.all([
      this.prisma.party.groupBy({
        by: ['status', 'classification'],
        where: { companyId, deletedAt: null, pendingUserVerification: false },
        _count: { _all: true },
      }),
      this.prisma.party.findMany({
        where: { companyId, deletedAt: null, pendingUserVerification: false },
        select: { partyTypes: true },
      }),
    ]);
    const statistics = {
      totalParties: 0,
      activeParties: 0,
      inactiveParties: 0,
      individualParties: 0,
      nonIndividualParties: 0,
      multiTypeParties: 0,
    };

    for (const group of groups) {
      const count = group._count._all;

      statistics.totalParties += count;
      if (group.status === PartyStatus.ACTIVE) statistics.activeParties += count;
      if (group.status === PartyStatus.INACTIVE) statistics.inactiveParties += count;
      if (group.classification === PartyClassification.INDIVIDUAL) statistics.individualParties += count;
      if (group.classification === PartyClassification.NON_INDIVIDUAL) statistics.nonIndividualParties += count;
    }

    statistics.multiTypeParties = partyTypes.filter((party) => party.partyTypes.length > 1).length;

    return statistics;
  }

  private async mapPartiesWithAuditUsers(parties: PartyWithDetails[]) {
    const userNames = await resolveAuditUserNames(
      this.core,
      parties.flatMap((party) => [party.createdByUserId, party.updatedByUserId]),
    );

    return parties.map((party) => mapParty(party, userNames));
  }

  private async normalizeCreateDto(
    companyId: number,
    dto: CreatePartyDto,
    options: {
      requirePartyCode?: boolean;
      resolveAddressNames?: boolean;
      deferEmployeePayable?: boolean;
    } = {},
  ): Promise<NormalizedPartyDto> {
    const partyTypes = this.normalizePartyTypes(dto.partyTypes);
    const termId = this.normalizeOptionalString(dto.termId);
    const defaultResponsibilityCenterId = this.normalizeOptionalString(dto.defaultResponsibilityCenterId);
    const defaultPaymentTypeId = this.normalizeOptionalString(dto.defaultPaymentTypeId);
    const defaultBankAccountId = this.normalizeOptionalString(dto.defaultBankAccountId);
    const partyEntityType = await this.resolvePartyEntityType(dto.classification, dto.partyEntityType);
    const partyEntityTypeIsGovernment = Boolean(partyEntityType?.isGovernment);

    if (termId) {
      await this.ensureTermBelongsToCompany(companyId, parsePositiveBigIntId(termId));
    }

    if (defaultResponsibilityCenterId) {
      await this.ensureResponsibilityCenterBelongsToCompany(companyId, parsePositiveBigIntId(defaultResponsibilityCenterId));
    }

    if (defaultPaymentTypeId) {
      await this.ensurePaymentTypeBelongsToCompany(companyId, parsePositiveBigIntId(defaultPaymentTypeId));
    }

    if (defaultBankAccountId) {
      await this.ensureBankAccountBelongsToCompany(companyId, parsePositiveBigIntId(defaultBankAccountId));
    }

    const normalized: NormalizedPartyDto = {
      ...dto,
      partyCodeNo: dto.partyCodeNo.trim(),
      partyEntityType: partyEntityType?.name ?? null,
      partyEntityTypeId: partyEntityType?.id ?? null,
      partyEntityTypeIsGovernment,
      partyTypes,
      status: dto.status ?? PartyStatus.ACTIVE,
      partyName: this.normalizeOptionalString(dto.partyName),
      tradeName: this.normalizeOptionalString(dto.tradeName),
      firstName: this.normalizeOptionalString(dto.firstName),
      middleName: this.normalizeOptionalString(dto.middleName),
      lastName: this.normalizeOptionalString(dto.lastName),
      suffixName: this.normalizeOptionalString(dto.suffixName),
      honorific: this.normalizeOptionalString(dto.honorific),
      gender: this.normalizeOptionalString(dto.gender),
      civilStatus: this.normalizeOptionalString(dto.civilStatus),
      nationality: this.normalizeOptionalString(dto.nationality) ?? (hasPersonalInformationPartyType(partyTypes) ? 'Filipino' : null),
      memberRegistrationDate: partyTypes.includes(PartyType.MEMBER) ? (this.normalizeOptionalString(dto.memberRegistrationDate) ?? getTodayDateValue()) : null,
      defaultReceivableAccount: this.normalizeOptionalString(dto.defaultReceivableAccount),
      customerAdvanceAccount: this.normalizeOptionalString(dto.customerAdvanceAccount),
      defaultPayableAccount: this.normalizeOptionalString(dto.defaultPayableAccount),
      vendorAdvanceAccount: this.normalizeOptionalString(dto.vendorAdvanceAccount),
      purchaseType: partyTypes.includes(PartyType.VENDOR) ? normalizePartyPurchaseTypes(dto.purchaseType) : [],
      employeePayableAccount: this.normalizeOptionalString(dto.employeePayableAccount),
      cashAdvanceLimit: partyTypes.includes(PartyType.EMPLOYEE) ? (dto.cashAdvanceLimit ?? null) : null,
      termId,
      defaultResponsibilityCenterId,
      defaultPaymentTypeId,
      defaultBankAccountId,
      defaultBank: this.normalizeOptionalString(dto.defaultBank),
      defaultBankAccountNo: this.normalizeOptionalString(dto.defaultBankAccountNo),
      tin: this.normalizeOptionalString(dto.tin),
      atcCode: this.normalizeOptionalString(dto.atcCode),
      defaultTaxTreatment: dto.defaultTaxTreatment ?? (partyTypes.includes(PartyType.VENDOR) ? 'Inclusive' : 'None'),
      defaultPurchaseInputVatTaxSourceKey: this.normalizeOptionalString(dto.defaultPurchaseInputVatTaxSourceKey),
      defaultPurchaseEwtTaxSourceKey: this.normalizeOptionalString(dto.defaultPurchaseEwtTaxSourceKey),
      defaultPurchaseFwtTaxSourceKey: partyEntityTypeIsGovernment ? this.normalizeOptionalString(dto.defaultPurchaseFwtTaxSourceKey) : null,
      defaultPurchaseWvatTaxSourceKey: partyEntityTypeIsGovernment ? this.normalizeOptionalString(dto.defaultPurchaseWvatTaxSourceKey) : null,
      defaultSalesOutputVatTaxSourceKey: this.normalizeOptionalString(dto.defaultSalesOutputVatTaxSourceKey),
      defaultSalesCwtTaxSourceKey: this.normalizeOptionalString(dto.defaultSalesCwtTaxSourceKey),
      defaultSalesWvatTaxSourceKey: partyEntityTypeIsGovernment ? this.normalizeOptionalString(dto.defaultSalesWvatTaxSourceKey) : null,
      contactPerson: this.normalizeOptionalString(dto.contactPerson),
      email: this.normalizeOptionalString(dto.email),
      contactNo: this.normalizeOptionalString(dto.contactNo),
      landline: this.normalizeOptionalString(dto.landline),
      addresses: (dto.addresses ?? []).map((address) => this.normalizeAddress(address)),
    };

    if (options.resolveAddressNames) {
      normalized.addresses = await Promise.all(normalized.addresses.map((address) => this.resolveImportAddressNames(address)));
    }

    this.validateParty(normalized, options.deferEmployeePayable);
    await this.ensurePartyChartAccounts(companyId, normalized);
    await this.ensurePartyTaxDefaults(normalized);

    if (options.requirePartyCode && !normalized.partyCodeNo) {
      throw new BadRequestException('Party code is required.');
    }

    return normalized;
  }

  private mergePartyDto(current: PartyWithDetails, dto: UpdatePartyDto): CreatePartyDto {
    const currentTaxDefaults = current;

    return {
      partyCodeNo: dto.partyCodeNo ?? current.partyCodeNo,
      classification: dto.classification ?? current.classification,
      partyEntityType: keepUnlessSent(dto.partyEntityType, current.partyEntityType?.name ?? null),
      partyTypes: dto.partyTypes ?? current.partyTypes,
      status: dto.status ?? current.status,
      partyName: keepUnlessSent(dto.partyName, current.partyName ?? null) ?? '',
      tradeName: keepUnlessSent(dto.tradeName, current.tradeName ?? null) ?? '',
      firstName: keepUnlessSent(dto.firstName, current.firstName ?? null) ?? '',
      middleName: keepUnlessSent(dto.middleName, current.middleName ?? null) ?? '',
      lastName: keepUnlessSent(dto.lastName, current.lastName ?? null) ?? '',
      suffixName: keepUnlessSent(dto.suffixName, current.suffixName ?? null) ?? '',
      honorific: keepUnlessSent(dto.honorific, current.honorific ?? null) ?? '',
      gender: keepUnlessSent(dto.gender, current.gender ?? null) ?? '',
      civilStatus: keepUnlessSent(dto.civilStatus, current.civilStatus ?? null) ?? '',
      nationality: keepUnlessSent(dto.nationality, current.nationality ?? null) ?? '',
      memberRegistrationDate: keepUnlessSent(dto.memberRegistrationDate, current.memberRegistrationDate?.toISOString().slice(0, 10) ?? null),
      addresses:
        dto.addresses ??
        current.addresses.map((address) => ({
          addressName: address.addressName,
          addressLine1: address.addressLine1,
          addressLine2: address.addressLine2,
          barangay: address.barangay,
          barangayCode: address.barangayCode,
          cityMunicipality: address.cityMunicipality,
          cityMunicipalityCode: address.cityMunicipalityCode,
          province: address.province,
          provinceCode: address.provinceCode,
          region: address.region,
          regionCode: address.regionCode,
          isBilling: address.isBilling,
          isBuilding: address.isBuilding,
          isDefault: address.isDefault,
          isDelivery: address.isDelivery,
          isForeign: address.isForeign,
          isHome: address.isHome,
        })),
      defaultReceivableAccount: keepUnlessSent(dto.defaultReceivableAccount, current.defaultReceivableAccountId?.toString() ?? null) ?? '',
      customerAdvanceAccount: keepUnlessSent(dto.customerAdvanceAccount, current.customerAdvanceAccountId?.toString() ?? null) ?? '',
      defaultPayableAccount: keepUnlessSent(dto.defaultPayableAccount, current.defaultPayableAccountId?.toString() ?? null) ?? '',
      vendorAdvanceAccount: keepUnlessSent(dto.vendorAdvanceAccount, current.vendorAdvanceAccountId?.toString() ?? null) ?? '',
      purchaseType: dto.purchaseType !== undefined ? (dto.purchaseType ?? []) : normalizePartyPurchaseTypes(current.purchaseType),
      employeePayableAccount: keepUnlessSent(dto.employeePayableAccount, current.employeePayableDisbursementTypeId?.toString() ?? null) ?? '',
      cashAdvanceLimit: keepUnlessSent(dto.cashAdvanceLimit, current.cashAdvanceLimit?.toNumber() ?? null),
      termId: keepUnlessSent(dto.termId, current.termId?.toString() ?? null) ?? '',
      defaultResponsibilityCenterId: keepUnlessSent(dto.defaultResponsibilityCenterId, current.defaultResponsibilityCenterId?.toString() ?? null) ?? '',
      defaultPaymentTypeId: keepUnlessSent(dto.defaultPaymentTypeId, current.defaultPaymentTypeId?.toString() ?? null) ?? '',
      defaultBankAccountId: dto.defaultBankAccountId !== undefined ? (dto.defaultBankAccountId ?? '') : (current.defaultBankAccountId?.toString() ?? ''),
      defaultBank: dto.defaultBank !== undefined ? dto.defaultBank : current.defaultBank,
      defaultBankAccountNo: dto.defaultBankAccountNo !== undefined ? dto.defaultBankAccountNo : current.defaultBankAccountNo,
      tin: keepUnlessSent(dto.tin, current.tin ?? null) ?? '',
      atcCode: keepUnlessSent(dto.atcCode, current.atcCode ?? null) ?? '',
      defaultTaxTreatment: dto.defaultTaxTreatment ?? current.defaultTaxTreatment,
      defaultPurchaseInputVatTaxSourceKey:
        keepUnlessSent(dto.defaultPurchaseInputVatTaxSourceKey, currentTaxDefaults.defaultPurchaseInputVatTaxSourceKey ?? null) ?? '',
      defaultPurchaseEwtTaxSourceKey: keepUnlessSent(dto.defaultPurchaseEwtTaxSourceKey, currentTaxDefaults.defaultPurchaseEwtTaxSourceKey ?? null) ?? '',
      defaultPurchaseFwtTaxSourceKey: keepUnlessSent(dto.defaultPurchaseFwtTaxSourceKey, currentTaxDefaults.defaultPurchaseFwtTaxSourceKey ?? null) ?? '',
      defaultPurchaseWvatTaxSourceKey: keepUnlessSent(dto.defaultPurchaseWvatTaxSourceKey, currentTaxDefaults.defaultPurchaseWvatTaxSourceKey ?? null) ?? '',
      defaultSalesOutputVatTaxSourceKey:
        keepUnlessSent(dto.defaultSalesOutputVatTaxSourceKey, currentTaxDefaults.defaultSalesOutputVatTaxSourceKey ?? null) ?? '',
      defaultSalesCwtTaxSourceKey: keepUnlessSent(dto.defaultSalesCwtTaxSourceKey, currentTaxDefaults.defaultSalesCwtTaxSourceKey ?? null) ?? '',
      defaultSalesWvatTaxSourceKey: keepUnlessSent(dto.defaultSalesWvatTaxSourceKey, currentTaxDefaults.defaultSalesWvatTaxSourceKey ?? null) ?? '',
      contactPerson: keepUnlessSent(dto.contactPerson, current.contactPerson ?? null) ?? '',
      email: keepUnlessSent(dto.email, current.email ?? null) ?? '',
      contactNo: keepUnlessSent(dto.contactNo, current.contactNo ?? null) ?? '',
      landline: keepUnlessSent(dto.landline, current.landline ?? null) ?? '',
    };
  }

  private validateParty(dto: NormalizedPartyDto, deferEmployeePayable = false) {
    if (dto.partyCodeNo && !dto.partyCodeNo.trim()) {
      throw new BadRequestException('Party code is required.');
    }

    if (dto.partyTypes.length === 0) {
      throw new BadRequestException('Select at least one party type.');
    }

    if (dto.classification === PartyClassification.NON_INDIVIDUAL && !dto.partyName) {
      throw new BadRequestException('Party name is required.');
    }

    if (dto.classification === PartyClassification.INDIVIDUAL) {
      if (!dto.firstName) {
        throw new BadRequestException('First name is required.');
      }

      if (!dto.lastName) {
        throw new BadRequestException('Last name is required.');
      }
    }

    if (
      dto.classification === PartyClassification.NON_INDIVIDUAL &&
      (dto.partyTypes.includes(PartyType.EMPLOYEE) || dto.partyTypes.includes(PartyType.MEMBER))
    ) {
      throw new BadRequestException('Employee and Member are only available for individual parties.');
    }

    if (dto.classification === PartyClassification.NON_INDIVIDUAL && !dto.partyEntityTypeId) {
      throw new BadRequestException('Select a party entity type.');
    }

    if (dto.partyTypes.includes(PartyType.EMPLOYEE) && !deferEmployeePayable) {
      if (!dto.employeePayableAccount) {
        throw new BadRequestException('Default Employee Payable Account is required.');
      }
    }
  }

  private async ensureIdentityAvailable(companyId: number, dto: CreatePartyDto, excludedPartyId?: bigint, tx: Prisma.TransactionClient = this.prisma) {
    if (dto.partyCodeNo) {
      const existingByCode = await tx.party.findFirst({
        where: {
          companyId,
          deletedAt: null,
          id: excludedPartyId ? { not: excludedPartyId } : undefined,
          partyCodeNo: { equals: dto.partyCodeNo, mode: 'insensitive' },
        },
        select: { id: true },
      });

      if (existingByCode) {
        throw new ConflictException('A party with this code already exists.');
      }
    }

    const displayName = this.getDisplayName(dto);

    if (!displayName) {
      return;
    }

    const existingParties = await tx.party.findMany({
      where: {
        companyId,
        deletedAt: null,
        id: excludedPartyId ? { not: excludedPartyId } : undefined,
      },
      select: {
        partyName: true,
        firstName: true,
        middleName: true,
        lastName: true,
        suffixName: true,
        classification: true,
      },
    });

    const normalizedDisplayName = this.normalizeIdentity(displayName);
    const hasMatchingName = existingParties.some(
      (party) =>
        this.normalizeIdentity(
          party.classification === PartyClassification.NON_INDIVIDUAL
            ? (party.partyName ?? '')
            : [party.firstName, party.middleName, party.lastName, party.suffixName].filter(Boolean).join(' '),
        ) === normalizedDisplayName,
    );

    if (hasMatchingName) {
      throw new ConflictException('A party with this name already exists.');
    }
  }

  private async resolveImportAddressNames(address: CreatePartyAddressDto) {
    if (address.isForeign) {
      return address;
    }

    if (!address.province || !address.cityMunicipality || !address.barangay) {
      return address;
    }

    const resolved = await this.addressService.resolveNames({
      barangay: address.barangay,
      cityMunicipality: address.cityMunicipality,
      province: address.province,
    });

    if (!resolved) {
      throw new BadRequestException(
        `Address not found: ${address.barangay}, ${address.cityMunicipality}, ${address.province}. Check the province, city/municipality, and barangay names.`,
      );
    }

    return {
      ...address,
      barangay: resolved.barangay.name,
      barangayCode: resolved.barangay.code,
      cityMunicipality: resolved.cityMunicipality.name,
      cityMunicipalityCode: resolved.cityMunicipality.code,
      province: resolved.province.name,
      provinceCode: resolved.province.code,
      region: resolved.region.name,
      regionCode: resolved.region.code,
    };
  }

  private ensureNoDuplicateImportIdentities(parties: CreatePartyDto[]) {
    const codes = new Set<string>();
    const names = new Set<string>();

    for (const party of parties) {
      const code = this.normalizeIdentity(party.partyCodeNo);
      const name = this.normalizeIdentity(this.getDisplayName(party));

      if (codes.has(code)) {
        throw new BadRequestException(`Duplicate party code in upload: ${party.partyCodeNo}.`);
      }

      if (name && names.has(name)) {
        throw new BadRequestException(`Duplicate party name in upload: ${this.getDisplayName(party)}.`);
      }

      codes.add(code);
      if (name) names.add(name);
    }
  }

  private ensureNoDuplicateImportNames(parties: CreatePartyDto[]) {
    const names = new Set<string>();

    for (const party of parties) {
      const name = this.normalizeIdentity(this.getDisplayName(party));

      if (name && names.has(name)) {
        throw new BadRequestException(`Duplicate party name in upload: ${this.getDisplayName(party)}.`);
      }

      if (name) names.add(name);
    }
  }

  private async resolvePartyCodeForCreate(
    tx: Prisma.TransactionClient,
    {
      branchUnitId,
      companyId,
      dto,
      isAuto,
    }: {
      branchUnitId: number;
      companyId: number;
      dto: CreatePartyDto;
      isAuto: boolean;
    },
  ) {
    if (!isAuto) {
      return dto.partyCodeNo;
    }

    return resolveTransactionNumberForCompanyBranch(
      tx,
      {
        branchUnitId,
        companyId,
        moduleCode: PartyTransactionModuleCode,
        requestedTransactionNumber: dto.partyCodeNo,
        isIssued: (transactionNumber) => this.isPartyCodeIssued(tx, companyId, transactionNumber),
      },
      this.core.numberingReferences(),
    );
  }

  private async resolveBranchUnitId(companyId: number, branchUnitId: number | null | undefined) {
    const branch = await this.core.findFirstCompanyUnit({
      where: {
        companyId,
        isActive: true,
        ...(branchUnitId ? { id: branchUnitId } : {}),
      },
      orderBy: [{ type: 'asc' }, { name: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });

    if (!branch) {
      throw new BadRequestException('Select an active branch.');
    }

    return branch.id;
  }

  private async isPartyCodeIssued(tx: Prisma.TransactionClient, companyId: number, partyCodeNo: string) {
    const existing = await tx.party.findFirst({
      where: {
        companyId,
        deletedAt: null,
        partyCodeNo: { equals: partyCodeNo, mode: 'insensitive' },
      },
      select: { id: true },
    });

    return Boolean(existing);
  }

  private async ensurePartyChartAccounts(companyId: number, dto: CreatePartyDto) {
    const requiredAccountIds = [
      dto.partyTypes.includes(PartyType.CUSTOMER) ? dto.defaultReceivableAccount : null,
      dto.partyTypes.includes(PartyType.CUSTOMER) ? dto.customerAdvanceAccount : null,
      dto.partyTypes.includes(PartyType.VENDOR) ? dto.defaultPayableAccount : null,
      dto.partyTypes.includes(PartyType.VENDOR) ? dto.vendorAdvanceAccount : null,
    ]
      .map((value) => parseOptionalPositiveBigIntId(value))
      .filter((value): value is bigint => value !== null);

    const uniqueAccountIds = [...new Set(requiredAccountIds)];
    const accounts = await this.prisma.chartAccount.findMany({
      where: {
        id: { in: uniqueAccountIds },
        companyId,
        deletedAt: null,
        isPostingAccount: true,
        status: ChartAccountStatus.ACTIVE,
      },
      select: { id: true },
    });

    if (accounts.length !== uniqueAccountIds.length) {
      throw new BadRequestException('Select active posting accounts from this company.');
    }

    const employeeDisbursementTypeIds = dto.partyTypes.includes(PartyType.EMPLOYEE)
      ? [dto.employeePayableAccount].filter((id): id is string => Boolean(id))
      : [];
    for (const id of new Set(employeeDisbursementTypeIds)) {
      const disbursementType = await this.prisma.disbursementType.findFirst({
        where: {
          id: parsePositiveBigIntId(id),
          companyId,
          status: ChartAccountStatus.ACTIVE,
          expenseCoa: { companyId, status: ChartAccountStatus.ACTIVE, deletedAt: null, isPostingAccount: true },
        },
        select: { id: true },
      });
      if (!disbursementType) {
        throw new BadRequestException('Select an active Disbursement Type from this company.');
      }
    }
  }

  private async ensurePartyTaxDefaults(dto: CreatePartyDto) {
    const defaultFields = [
      {
        sourceKey: dto.defaultPurchaseInputVatTaxSourceKey,
        transactionType: 'Purchases',
        taxTypes: ['INPUT VAT'],
        label: 'Purchase Input VAT',
      },
      {
        sourceKey: dto.defaultPurchaseEwtTaxSourceKey,
        transactionType: 'Purchases',
        taxTypes: ['EWT'],
        label: 'Purchase Expanded Withholding Tax',
      },
      {
        sourceKey: dto.defaultPurchaseFwtTaxSourceKey,
        transactionType: 'Purchases',
        taxTypes: ['FWT'],
        label: 'Purchase Final Withholding Tax',
      },
      {
        sourceKey: dto.defaultPurchaseWvatTaxSourceKey,
        transactionType: 'Purchases',
        taxTypes: ['EWT', 'WVAT'],
        officialAtcCodePrefix: 'WV',
        label: 'Purchase VAT Withholding',
      },
      {
        sourceKey: dto.defaultSalesOutputVatTaxSourceKey,
        transactionType: 'Sales',
        taxTypes: ['OUTPUT VAT'],
        label: 'Sales Output VAT',
      },
      {
        sourceKey: dto.defaultSalesCwtTaxSourceKey,
        transactionType: 'Sales',
        taxTypes: ['CWT'],
        label: 'Sales Creditable Withholding Tax',
      },
      {
        sourceKey: dto.defaultSalesWvatTaxSourceKey,
        transactionType: 'Sales',
        taxTypes: ['WVAT'],
        label: 'Sales VAT Withholding',
      },
    ].filter((field) => Boolean(field.sourceKey));

    if (defaultFields.length === 0) {
      return;
    }

    const taxes = await this.prisma.tax.findMany({
      where: {
        sourceKey: {
          in: defaultFields.map((field) => field.sourceKey as string),
        },
      },
      select: {
        sourceKey: true,
        officialAtcCode: true,
        taxType: true,
        transactionType: true,
      },
    });
    const taxBySourceKey = new Map(taxes.map((tax) => [tax.sourceKey, tax]));

    for (const field of defaultFields) {
      const tax = taxBySourceKey.get(field.sourceKey as string);

      if (
        !tax ||
        tax.transactionType !== field.transactionType ||
        !field.taxTypes.includes(tax.taxType) ||
        (field.officialAtcCodePrefix && !tax.officialAtcCode?.startsWith(field.officialAtcCodePrefix))
      ) {
        throw new BadRequestException(`Select a valid ${field.label} tax.`);
      }
    }
  }

  private parseOptionalDate(value: string | null | undefined) {
    const normalized = value?.trim();

    return normalized ? new Date(`${normalized}T00:00:00.000Z`) : null;
  }

  private async ensureTermBelongsToCompany(companyId: number, termId: bigint) {
    const term = await this.prisma.term.findFirst({
      where: { id: termId, companyId, deletedAt: null, dateMode: { not: 'HOUR' } },
      select: { id: true },
    });

    if (!term) {
      throw new BadRequestException('Selected term does not exist.');
    }
  }

  private async ensureResponsibilityCenterBelongsToCompany(companyId: number, centerId: bigint) {
    const center = await this.prisma.responsibilityCenter.findFirst({
      where: { id: centerId, companyId, deletedAt: null },
      select: { id: true },
    });

    if (!center) {
      throw new BadRequestException('Selected responsibility center does not exist.');
    }
  }

  private async ensurePaymentTypeBelongsToCompany(companyId: number, paymentTypeId: bigint) {
    const paymentType = await this.prisma.paymentType.findFirst({
      where: { id: paymentTypeId, companyId, deletedAt: null },
      select: { id: true },
    });

    if (!paymentType) {
      throw new BadRequestException('Selected payment type does not exist.');
    }
  }

  private async ensureBankAccountBelongsToCompany(companyId: number, bankAccountId: bigint) {
    const bankAccount = await this.prisma.bankAccount.findFirst({
      where: { id: bankAccountId, companyId },
      select: { id: true },
    });

    if (!bankAccount) {
      throw new BadRequestException('Default bank account must belong to the active company.');
    }
  }

  private async resolvePartyEntityType(classification: PartyClassification, value: string | null | undefined) {
    if (classification === PartyClassification.INDIVIDUAL) {
      return null;
    }

    const name = this.normalizeOptionalString(value);

    if (!name) {
      return null;
    }

    const partyEntityType = await this.prisma.partyEntityType.findFirst({
      where: {
        name: { equals: name, mode: 'insensitive' },
        status: PartyStatus.ACTIVE,
      },
    });

    if (!partyEntityType) {
      throw new BadRequestException('Choose a valid party entity type.');
    }

    if (partyEntityType.classification !== classification) {
      throw new BadRequestException('Choose a non-individual party entity type.');
    }

    return partyEntityType;
  }

  private async findPartyOrThrow(companyId: number, partyId: bigint) {
    const party = await this.prisma.party.findFirst({
      where: { id: partyId, companyId, deletedAt: null, pendingUserVerification: false },
      include: PartyInclude,
    });

    if (!party) {
      throw new NotFoundException('Party record not found.');
    }

    return party;
  }

  private toPartyData(dto: NormalizedPartyDto) {
    return {
      termId: dto.termId ? parsePositiveBigIntId(dto.termId) : null,
      defaultResponsibilityCenterId: dto.defaultResponsibilityCenterId ? parsePositiveBigIntId(dto.defaultResponsibilityCenterId) : null,
      defaultPaymentTypeId: dto.defaultPaymentTypeId ? parsePositiveBigIntId(dto.defaultPaymentTypeId) : null,
      defaultBankAccountId: dto.defaultBankAccountId ? parsePositiveBigIntId(dto.defaultBankAccountId) : null,
      defaultBank: dto.defaultBank,
      defaultBankAccountNo: dto.defaultBankAccountNo,
      partyCodeNo: dto.partyCodeNo,
      classification: dto.classification,
      partyEntityTypeId: dto.partyEntityTypeId,
      partyTypes: dto.partyTypes,
      status: dto.status ?? PartyStatus.ACTIVE,
      partyName: dto.classification === PartyClassification.NON_INDIVIDUAL ? dto.partyName : null,
      tradeName: dto.classification === PartyClassification.NON_INDIVIDUAL ? dto.tradeName : null,
      firstName: dto.classification === PartyClassification.INDIVIDUAL ? dto.firstName : null,
      middleName: dto.classification === PartyClassification.INDIVIDUAL ? dto.middleName : null,
      lastName: dto.classification === PartyClassification.INDIVIDUAL ? dto.lastName : null,
      suffixName: dto.classification === PartyClassification.INDIVIDUAL ? dto.suffixName : null,
      honorific: dto.classification === PartyClassification.INDIVIDUAL ? dto.honorific : null,
      gender: hasPersonalInformationPartyType(dto.partyTypes) ? dto.gender : null,
      civilStatus: hasPersonalInformationPartyType(dto.partyTypes) ? dto.civilStatus : null,
      nationality: hasPersonalInformationPartyType(dto.partyTypes) ? (dto.nationality ?? null) : null,
      memberRegistrationDate: dto.partyTypes.includes(PartyType.MEMBER) ? this.parseOptionalDate(dto.memberRegistrationDate) : null,
      defaultReceivableAccountId: dto.partyTypes.includes(PartyType.CUSTOMER) ? parseOptionalPositiveBigIntId(dto.defaultReceivableAccount) : null,
      customerAdvanceAccountId: dto.partyTypes.includes(PartyType.CUSTOMER) ? parseOptionalPositiveBigIntId(dto.customerAdvanceAccount) : null,
      defaultPayableAccountId: dto.partyTypes.includes(PartyType.VENDOR) ? parseOptionalPositiveBigIntId(dto.defaultPayableAccount) : null,
      vendorAdvanceAccountId: dto.partyTypes.includes(PartyType.VENDOR) ? parseOptionalPositiveBigIntId(dto.vendorAdvanceAccount) : null,
      purchaseType: dto.partyTypes.includes(PartyType.VENDOR) ? (dto.purchaseType ?? []) : [],
      employeePayableDisbursementTypeId: dto.partyTypes.includes(PartyType.EMPLOYEE) ? parseOptionalPositiveBigIntId(dto.employeePayableAccount) : null,
      cashAdvanceLimit: dto.partyTypes.includes(PartyType.EMPLOYEE) ? dto.cashAdvanceLimit : null,
      tin: dto.tin,
      atcCode: dto.atcCode,
      defaultTaxTreatment: dto.defaultTaxTreatment,
      defaultPurchaseInputVatTaxSourceKey: dto.partyTypes.includes(PartyType.VENDOR) ? dto.defaultPurchaseInputVatTaxSourceKey : null,
      defaultPurchaseEwtTaxSourceKey: dto.partyTypes.includes(PartyType.VENDOR) ? dto.defaultPurchaseEwtTaxSourceKey : null,
      defaultPurchaseFwtTaxSourceKey: dto.partyTypes.includes(PartyType.VENDOR) && dto.partyEntityTypeIsGovernment ? dto.defaultPurchaseFwtTaxSourceKey : null,
      defaultPurchaseWvatTaxSourceKey:
        dto.partyTypes.includes(PartyType.VENDOR) && dto.partyEntityTypeIsGovernment ? dto.defaultPurchaseWvatTaxSourceKey : null,
      defaultSalesOutputVatTaxSourceKey: dto.partyTypes.includes(PartyType.CUSTOMER) ? dto.defaultSalesOutputVatTaxSourceKey : null,
      defaultSalesCwtTaxSourceKey: dto.partyTypes.includes(PartyType.CUSTOMER) ? dto.defaultSalesCwtTaxSourceKey : null,
      defaultSalesWvatTaxSourceKey: dto.partyTypes.includes(PartyType.CUSTOMER) && dto.partyEntityTypeIsGovernment ? dto.defaultSalesWvatTaxSourceKey : null,
      contactPerson: dto.contactPerson,
      email: dto.email,
      contactNo: dto.contactNo,
      landline: dto.landline,
    };
  }

  private toAddressData(address: CreatePartyAddressDto) {
    return {
      addressName: address.addressName.trim() || 'Address',
      addressLine1: address.addressLine1.trim(),
      addressLine2: address.addressLine2.trim(),
      barangay: this.normalizeOptionalString(address.barangay),
      barangayCode: this.normalizeOptionalString(address.barangayCode),
      cityMunicipality: this.normalizeOptionalString(address.cityMunicipality),
      cityMunicipalityCode: this.normalizeOptionalString(address.cityMunicipalityCode),
      province: this.normalizeOptionalString(address.province),
      provinceCode: this.normalizeOptionalString(address.provinceCode),
      region: this.normalizeOptionalString(address.region),
      regionCode: this.normalizeOptionalString(address.regionCode),
      isBilling: address.isBilling,
      isBuilding: Boolean(address.isBuilding),
      isDefault: address.isDefault,
      isDelivery: address.isDelivery,
      isForeign: Boolean(address.isForeign),
      isHome: Boolean(address.isHome),
    };
  }

  private normalizeAddress(address: CreatePartyAddressDto): CreatePartyAddressDto {
    return {
      ...address,
      addressName: address.addressName.trim() || 'Address',
      addressLine1: address.addressLine1.trim(),
      addressLine2: address.addressLine2.trim(),
      barangay: this.normalizeOptionalString(address.barangay),
      barangayCode: this.normalizeOptionalString(address.barangayCode),
      cityMunicipality: this.normalizeOptionalString(address.cityMunicipality),
      cityMunicipalityCode: this.normalizeOptionalString(address.cityMunicipalityCode),
      province: this.normalizeOptionalString(address.province),
      provinceCode: this.normalizeOptionalString(address.provinceCode),
      region: this.normalizeOptionalString(address.region),
      regionCode: this.normalizeOptionalString(address.regionCode),
      isBuilding: Boolean(address.isBuilding),
      isForeign: Boolean(address.isForeign),
      isHome: Boolean(address.isHome),
    };
  }

  private normalizePartyTypes(partyTypes: PartyType[]) {
    return [...new Set(partyTypes)];
  }

  private getDisplayName(dto: CreatePartyDto) {
    if (dto.classification === PartyClassification.NON_INDIVIDUAL) {
      return dto.partyName ?? '';
    }

    return [dto.firstName, dto.middleName, dto.lastName, dto.suffixName]
      .map((part) => part?.trim() ?? '')
      .filter(Boolean)
      .join(' ');
  }

  private normalizeIdentity(value: string) {
    return normalizeWhitespace(value).toLowerCase();
  }

  private normalizeOptionalString(value: string | null | undefined) {
    const normalized = value?.trim() ?? '';

    return normalized || null;
  }
}

type NormalizedPartyDto = Omit<CreatePartyDto, 'addresses'> & {
  addresses: CreatePartyAddressDto[];
  partyEntityTypeId: bigint | null;
  partyEntityTypeIsGovernment: boolean;
};

function hasPersonalInformationPartyType(partyTypes: PartyType[]) {
  return partyTypes.includes(PartyType.EMPLOYEE) || partyTypes.includes(PartyType.MEMBER);
}

function getTodayDateValue() {
  return new Date().toISOString().slice(0, 10);
}

function keepUnlessSent<T>(next: T | undefined, current: T): T {
  return next !== undefined ? next : current;
}
