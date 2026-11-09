import { ImportItemsDto, ImportItemsResponseDto } from './dto/import-items.dto';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BadRequestException, ConflictException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { ItemSupplierDto } from './dto/item-supplier.dto';
import { Prisma, TransactionNumberInputMode, TransactionNumberStatus } from '#gr8neo/prisma/books';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { throwConflictOnPrismaUniqueError } from '../../../common/utils/prisma-error.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CreateItemBasicInfoDto, UpdateItemBasicInfoDto, ItemBasicInfoResponseDto, ItemBasicInfoStatus } from './dto/item-basic-info.dto';
import type { ItemBasicInfoType } from './dto/item-basic-info.dto';
import { UpsertItemPricingDto, ItemPricingResponseDto } from './dto/item-pricing.dto';
import { CreateItemsQuickEntryDto } from './dto/item-quick-entry.dto';
import {
  findTransactionNumberForCompanyBranch,
  generateTransactionNumberForCompanyBranch,
} from '../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';

const include = {
  category: true,
  unitOfMeasurement: true,
  responsibilityCenter: true,
  pricing: true,
  suppliers: { orderBy: { sortOrder: 'asc' }, include: { supplier: true } },
} as const;
type Item = Prisma.ItemBasicInfoGetPayload<{ include: typeof include }>;

@Injectable()
export class ItemsService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  private async authorize(user: AuthUser, action: PermissionAction) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'I', action, 'You do not have permission to manage items.');
    return companyId;
  }

  async findAll(user: AuthUser) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    const items = await this.prisma.itemBasicInfo.findMany({ where: { companyId, deletedAt: null }, include, orderBy: [{ name: 'asc' }, { id: 'asc' }] });
    return { items: items.map(mapItem) };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    return mapItem(await this.findOrThrow(companyId, parsePositiveBigIntId(id)));
  }

  async create(user: AuthUser, dto: CreateItemBasicInfoDto) {
    const companyId = await this.authorize(user, PermissionAction.CREATE);
    await this.validateReferences(companyId, dto);
    await this.validateSuppliers(companyId, dto.suppliers);
    const { branchUnitId: requestedBranchUnitId, pricing, ...itemData } = dto;
    try {
      const item = await this.prisma.$transaction(async (tx) => {
        const branchUnitId = requestedBranchUnitId ?? (await this.findItemNumberingBranch(tx, companyId));
        const sequence = branchUnitId
          ? await findTransactionNumberForCompanyBranch(tx, { branchUnitId, companyId, moduleCode: 'I' }, this.core.numberingReferences())
          : null;
        let code = dto.code.trim();

        if (sequence?.inputMode === TransactionNumberInputMode.AUTO && branchUnitId) {
          const generated = await generateTransactionNumberForCompanyBranch(
            tx,
            {
              branchUnitId,
              companyId,
              moduleCode: 'I',
              isIssued: (candidate) => this.isItemCodeIssued(tx, companyId, candidate),
            },
            this.core.numberingReferences(),
          );
          code = generated.transactionNumber;
        } else {
          await this.validateCode(companyId, code, undefined, tx);
        }

        return tx.itemBasicInfo.create({
          data: {
            ...itemData,
            suppliers: dto.suppliers ? { create: supplierData(dto.suppliers) } : undefined,
            companyId,
            code,
            name: dto.name.trim(),
            categoryId: parsePositiveBigIntId(dto.categoryId),
            unitOfMeasurementId: parsePositiveBigIntId(dto.unitOfMeasurementId),
            responsibilityCenterId: dto.responsibilityCenterId ? parsePositiveBigIntId(dto.responsibilityCenterId) : null,
            tags: dto.tags ?? [],
            createdByUserId: user.id,
            pricing: pricing
              ? {
                  create: {
                    companyId,
                    cost: pricing.cost ?? 0,
                    wholesalePrice: pricing.wholesalePrice ?? 0,
                    wholesaleQuantity: pricing.wholesaleQuantity ?? 1,
                    promoPrice: pricing.promoPrice ?? 0,
                    discount: pricing.discount ?? 0,
                    sellingPrice:
                      pricing.sellingPrice ??
                      ((pricing.promoPrice ?? 0) > 0 ? pricing.promoPrice! : pricing.wholesalePrice ?? 0),
                    suggestedPrice: pricing.suggestedPrice ?? 0,
                    taxTreatment: pricing.taxTreatment?.trim() || null,
                    createdByUserId: user.id,
                  },
                }
              : undefined,
          },
          include,
        });
      });

      return mapItem(item);
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'An item with this code already exists.');
      throw error;
    }
  }

  async createQuickEntry(user: AuthUser, dto: CreateItemsQuickEntryDto): Promise<{ items: ItemBasicInfoResponseDto[] }> {
    const companyId = await this.authorize(user, PermissionAction.CREATE);
    if (!dto.items?.length || dto.items.length > 50) throw new BadRequestException('Enter between 1 and 50 items.');
    for (const [index, row] of dto.items.entries()) {
      try {
        await this.validateReferences(companyId, row);
      } catch {
        throw new BadRequestException(`Row ${index + 1}: select an active category and unit of measurement in the current company.`);
      }
    }

    try {
      const items = await this.prisma.$transaction(async (tx) => {
        const branchUnitId = dto.branchUnitId ?? (await this.findItemNumberingBranch(tx, companyId));
        const sequence = branchUnitId
          ? await findTransactionNumberForCompanyBranch(tx, { branchUnitId, companyId, moduleCode: 'I' }, this.core.numberingReferences())
          : null;
        const created: Item[] = [];

        for (const [index, row] of dto.items.entries()) {
          let code = row.code?.trim() ?? '';
          if (sequence?.inputMode === TransactionNumberInputMode.AUTO && branchUnitId) {
            const generated = await generateTransactionNumberForCompanyBranch(
              tx,
              { branchUnitId, companyId, moduleCode: 'I', isIssued: (candidate) => this.isItemCodeIssued(tx, companyId, candidate) },
              this.core.numberingReferences(),
            );
            code = generated.transactionNumber;
          } else {
            try {
              await this.validateCode(companyId, code, undefined, tx);
            } catch {
              throw new BadRequestException(`Row ${index + 1}: enter a unique item code.`);
            }
          }

          created.push(
            await tx.itemBasicInfo.create({
              data: {
                companyId,
                code,
                name: row.name.trim(),
                itemType: row.itemType,
                categoryId: parsePositiveBigIntId(row.categoryId),
                unitOfMeasurementId: parsePositiveBigIntId(row.unitOfMeasurementId),
                brand: row.brand?.trim() ?? '',
                tags: [],
                createdByUserId: user.id,
                pricing: {
                  create: {
                    companyId,
                    cost: row.cost,
                    wholesalePrice: row.wholesalePrice,
                    wholesaleQuantity: row.wholesaleQuantity,
                    promoPrice: row.promoPrice,
                    discount: row.discount,
                    suggestedPrice: row.suggestedPrice,
                    sellingPrice: row.promoPrice > 0 ? row.promoPrice : row.wholesalePrice,
                    taxTreatment: row.taxTreatment.trim() || null,
                    createdByUserId: user.id,
                  },
                },
              },
              include,
            }),
          );
        }
        return created;
      });
      return { items: items.map(mapItem) };
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'An item with this code already exists.');
      throw error;
    }
  }

  async importItems(user: AuthUser, dto: ImportItemsDto): Promise<ImportItemsResponseDto> {
    // Fail authorization before saving any rows or returning row-level results.
    await this.authorize(user, PermissionAction.CREATE);
    const items: ItemBasicInfoResponseDto[] = [];
    for (const [index, row] of dto.items.entries()) {
      try {
        items.push(await this.create(user, { ...row, code: row.code ?? '', branchUnitId: dto.branchUnitId }));
      } catch (error) {
        // Each create commits its item and sequence together. Report the saved prefix
        // so clients retain only unsaved rows for correction and retry.
        if (error instanceof HttpException && [401, 403].includes(error.getStatus())) throw error;
        return {
          items,
          importedCount: items.length,
          failure: {
            row: index + 1,
            message: error instanceof HttpException && error.getStatus() < 500 ? error.message : 'Could not save this item. Please try again.',
          },
        };
      }
    }
    return { items, importedCount: items.length, failure: null };
  }

  async update(user: AuthUser, id: string, dto: UpdateItemBasicInfoDto) {
    const companyId = await this.authorize(user, PermissionAction.UPDATE);
    const itemId = parsePositiveBigIntId(id);
    const existing = await this.findOrThrow(companyId, itemId);
    await this.validateReferences(companyId, dto, existing);
    if (dto.code !== undefined) await this.validateCode(companyId, dto.code, itemId);
    await this.validateSuppliers(companyId, dto.suppliers);
    try {
      return mapItem(
        await this.prisma.itemBasicInfo.update({
          where: { id: itemId, companyId },
          data: {
            ...dto,
            suppliers: dto.suppliers === undefined ? undefined : { deleteMany: {}, create: supplierData(dto.suppliers) },
            categoryId: dto.categoryId === undefined ? undefined : parsePositiveBigIntId(dto.categoryId),
            unitOfMeasurementId: dto.unitOfMeasurementId === undefined ? undefined : parsePositiveBigIntId(dto.unitOfMeasurementId),
            responsibilityCenterId:
              dto.responsibilityCenterId === undefined
                ? undefined
                : dto.responsibilityCenterId === null
                  ? null
                  : parsePositiveBigIntId(dto.responsibilityCenterId),
            updatedByUserId: user.id,
            updatedAt: new Date(),
          },
          include,
        }),
      );
    } catch (error) {
      throwConflictOnPrismaUniqueError(error, 'An item with this code already exists.');
      throw error;
    }
  }

  async getPricing(user: AuthUser, itemId: string): Promise<ItemPricingResponseDto> {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    const parsedItemId = parsePositiveBigIntId(itemId);
    await this.findOrThrow(companyId, parsedItemId);

    const pricing = await this.prisma.itemPricing.findFirst({
      where: { companyId, itemId: parsedItemId, deletedAt: null },
    });

    if (!pricing) {
      return {
        id: '',
        itemId,
        cost: 0,
        wholesalePrice: 0,
        wholesaleQuantity: 1,
        promoPrice: 0,
        discount: 0,
        sellingPrice: 0,
        suggestedPrice: 0,
        taxTreatment: null,
        updatedAt: null,
      };
    }

    return mapPricing(pricing);
  }

  async upsertPricing(user: AuthUser, itemId: string, dto: UpsertItemPricingDto): Promise<ItemPricingResponseDto> {
    const companyId = await this.authorize(user, PermissionAction.UPDATE);
    const parsedItemId = parsePositiveBigIntId(itemId);
    await this.findOrThrow(companyId, parsedItemId);

    const cost = dto.cost !== undefined ? dto.cost : 0;
    const wholesalePrice = dto.wholesalePrice !== undefined ? dto.wholesalePrice : 0;
    const wholesaleQuantity = dto.wholesaleQuantity !== undefined ? dto.wholesaleQuantity : 1;
    const promoPrice = dto.promoPrice !== undefined ? dto.promoPrice : 0;
    const discount = dto.discount !== undefined ? dto.discount : 0;
    const sellingPrice = dto.sellingPrice !== undefined ? dto.sellingPrice : 0;
    const suggestedPrice = dto.suggestedPrice !== undefined ? dto.suggestedPrice : 0;
    const taxTreatment = dto.taxTreatment !== undefined ? dto.taxTreatment?.trim() || null : undefined;

    const pricing = await this.prisma.itemPricing.upsert({
      where: {
        itemId: parsedItemId,
      },
      update: {
        companyId,
        cost: dto.cost !== undefined ? cost : undefined,
        wholesalePrice: dto.wholesalePrice !== undefined ? wholesalePrice : undefined,
        wholesaleQuantity: dto.wholesaleQuantity !== undefined ? wholesaleQuantity : undefined,
        promoPrice: dto.promoPrice !== undefined ? promoPrice : undefined,
        discount: dto.discount !== undefined ? discount : undefined,
        sellingPrice: dto.sellingPrice !== undefined ? sellingPrice : undefined,
        suggestedPrice: dto.suggestedPrice !== undefined ? suggestedPrice : undefined,
        taxTreatment,
        updatedByUserId: user.id,
        updatedAt: new Date(),
        deletedAt: null,
      },
      create: {
        companyId,
        itemId: parsedItemId,
        cost,
        wholesalePrice,
        wholesaleQuantity,
        promoPrice,
        discount,
        sellingPrice,
        suggestedPrice,
        taxTreatment: taxTreatment ?? null,
        createdByUserId: user.id,
      },
    });

    return mapPricing(pricing);
  }

  private async validateSuppliers(companyId: number, rows?: ItemSupplierDto[]) {
    if (rows === undefined) return;
    if (rows.length && rows.filter((row) => row.isDefault).length !== 1) throw new BadRequestException('Choose exactly one default supplier.');
    const ids = rows.map((row) => parsePositiveBigIntId(row.supplierId));
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Remove duplicate suppliers.');
    const count = await this.prisma.party.count({ where: { id: { in: ids }, companyId, deletedAt: null, status: 'ACTIVE', partyTypes: { has: 'VENDOR' } } });
    if (count !== ids.length) throw new BadRequestException('Select active vendor suppliers in the current company.');
  }

  private async findOrThrow(companyId: number, id: bigint) {
    const item = await this.prisma.itemBasicInfo.findFirst({ where: { id, companyId, deletedAt: null }, include });
    if (!item) throw new NotFoundException('Item not found.');
    return item;
  }

  private async validateCode(companyId: number, code: string, excludedId?: bigint, client: Prisma.TransactionClient = this.prisma) {
    if (!code.trim()) throw new BadRequestException('Item code is required.');
    const duplicate = await client.itemBasicInfo.findFirst({
      where: { companyId, id: excludedId ? { not: excludedId } : undefined, code: { equals: code.trim(), mode: 'insensitive' } },
    });
    if (duplicate) throw new ConflictException('An item with this code already exists.');
  }

  private async isItemCodeIssued(client: Prisma.TransactionClient, companyId: number, code: string) {
    return Boolean(
      await client.itemBasicInfo.findFirst({
        where: { companyId, code: { equals: code.trim(), mode: 'insensitive' } },
        select: { id: true },
      }),
    );
  }

  private async findItemNumberingBranch(client: Prisma.TransactionClient, companyId: number) {
    const [module, branches] = await Promise.all([
      this.core.findFirstModule({ where: { code: 'I', isActive: true }, select: { id: true } }),
      this.core.findManyCompanyUnits({ where: { companyId, isActive: true }, select: { id: true } }),
    ]);
    if (!module) return undefined;
    const sequence = await client.transactionNumberSequence.findFirst({
      where: {
        moduleId: module.id,
        branchUnitId: { in: branches.map((branch) => branch.id) },
        status: TransactionNumberStatus.ACTIVE,
      },
      orderBy: { branchUnitId: 'asc' },
      select: { branchUnitId: true },
    });

    return sequence?.branchUnitId;
  }

  private async validateReferences(companyId: number, dto: UpdateItemBasicInfoDto, existing?: Item) {
    if (dto.categoryId !== undefined) {
      const id = parsePositiveBigIntId(dto.categoryId);
      const record = await this.prisma.itemCategory.findFirst({ where: { id, companyId, deletedAt: null } });
      if (!record || (record.status !== 'ACTIVE' && existing?.categoryId !== id))
        throw new BadRequestException('Select an active category in the current company.');
    }
    if (dto.unitOfMeasurementId !== undefined) {
      const id = parsePositiveBigIntId(dto.unitOfMeasurementId);
      const record = await this.prisma.unitOfMeasurement.findFirst({ where: { id, companyId, deletedAt: null } });
      if (!record || (record.status !== 'ACTIVE' && existing?.unitOfMeasurementId !== id))
        throw new BadRequestException('Select an active unit of measurement in the current company.');
    }
    if (dto.responsibilityCenterId != null) {
      const id = parsePositiveBigIntId(dto.responsibilityCenterId);
      const record = await this.prisma.responsibilityCenter.findFirst({ where: { id, companyId, deletedAt: null } });
      if (!record || (record.status !== 'ACTIVE' && existing?.responsibilityCenterId !== id))
        throw new BadRequestException('Select an active responsibility center in the current company.');
    }
  }
}

function mapItem(item: Item): ItemBasicInfoResponseDto {
  return {
    suppliers: item.suppliers.map((row) => ({
      id: row.id.toString(),
      supplierName: row.supplier.partyName || [row.supplier.firstName, row.supplier.lastName].filter(Boolean).join(' '),
      supplierId: row.supplierId.toString(),
      supplierCode: row.supplierCode,
      leadTime: row.leadTime,
      cost: Number(row.cost),
      isDefault: row.isDefault,
    })),
    id: item.id.toString(),
    code: item.code,
    skuCode: item.skuCode ?? '',
    name: item.name,
    itemType: item.itemType as ItemBasicInfoType | null,
    barcode: item.barcode ?? '',
    categoryId: item.categoryId.toString(),
    categoryName: item.category.name,
    unitOfMeasurementId: item.unitOfMeasurementId.toString(),
    unitOfMeasurementSymbol: item.unitOfMeasurement.symbol,
    brand: item.brand ?? '',
    model: item.model ?? '',
    externalReferenceCode: item.externalReferenceCode ?? '',
    responsibilityCenterId: item.responsibilityCenterId?.toString() ?? null,
    responsibilityCenterName: item.responsibilityCenter?.name ?? '',
    description: item.description ?? '',
    tags: Array.isArray(item.tags) ? item.tags.filter((tag): tag is string => typeof tag === 'string') : [],
    status: item.status as ItemBasicInfoStatus,
    costPrice: item.pricing ? Number(item.pricing.cost) : 0,
    wholesalePrice: item.pricing ? Number(item.pricing.wholesalePrice) : 0,
    wholesaleQuantity: item.pricing?.wholesaleQuantity ?? 1,
    promoPrice: item.pricing ? Number(item.pricing.promoPrice) : 0,
    discount: item.pricing ? Number(item.pricing.discount) : 0,
    sellingPrice: item.pricing ? Number(item.pricing.sellingPrice) : 0,
    suggestedPrice: item.pricing ? Number(item.pricing.suggestedPrice) : 0,
    taxTreatment: item.pricing?.taxTreatment ?? null,
  };
}

function mapPricing(pricing: Prisma.ItemPricingGetPayload<object>): ItemPricingResponseDto {
  return {
    id: pricing.id.toString(),
    itemId: pricing.itemId.toString(),
    cost: Number(pricing.cost),
    wholesalePrice: Number(pricing.wholesalePrice),
    wholesaleQuantity: pricing.wholesaleQuantity,
    promoPrice: Number(pricing.promoPrice),
    discount: Number(pricing.discount),
    sellingPrice: Number(pricing.sellingPrice),
    suggestedPrice: Number(pricing.suggestedPrice),
    taxTreatment: pricing.taxTreatment ?? null,
    updatedAt: pricing.updatedAt ? pricing.updatedAt.toISOString() : null,
  };
}

function supplierData(rows: ItemSupplierDto[]) {
  return rows.map((row, sortOrder) => ({
    supplierId: parsePositiveBigIntId(row.supplierId),
    supplierCode: row.supplierCode ?? '',
    leadTime: row.leadTime ?? '',
    cost: row.cost,
    isDefault: row.isDefault,
    sortOrder,
  }));
}
