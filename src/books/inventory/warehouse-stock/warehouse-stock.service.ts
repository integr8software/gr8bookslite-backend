import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { canAccessModuleAction, ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { SaveWarehouseStockOpeningDto } from './dto/save-warehouse-stock-opening.dto';
import { getWarehouseStockSnapshot } from './warehouse-stock-balance';

@Injectable()
export class WarehouseStockService {
  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  async findAll(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    if (!['WSI', 'DR', 'WM'].some((moduleCode) => canAccessModuleAction(user, companyId, moduleCode, PermissionAction.VIEW))) {
      throw new ForbiddenException('You do not have permission to view warehouse stock.');
    }
    const snapshot = await getWarehouseStockSnapshot(this.prismaProvider.persistence, companyId);
    return { ...snapshot, canEditOpening: canAccessModuleAction(user, companyId, 'WM', PermissionAction.UPDATE) };
  }

  async saveOpening(user: AuthUser, dto: SaveWarehouseStockOpeningDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'WM', PermissionAction.UPDATE, 'You do not have permission to set opening stock.');
    const warehouseId = parsePositiveBigIntId(dto.warehouseId);
    const itemId = parsePositiveBigIntId(dto.itemId);
    const quantity = new Prisma.Decimal(dto.quantity);
    if (!quantity.isFinite() || quantity.lt(0)) throw new BadRequestException('Opening stock must be a non-negative quantity.');
    await this.prismaProvider.persistence.$transaction(
      async (tx) => {
        const [warehouse, item, existing] = await Promise.all([
          tx.warehouse.findFirst({ where: { id: warehouseId, companyId, deletedAt: null }, select: { id: true } }),
          tx.itemBasicInfo.findFirst({ where: { id: itemId, companyId, deletedAt: null }, select: { id: true, itemType: true } }),
          tx.warehouseStockOpening.findUnique({ where: { companyId_warehouseId_itemId: { companyId, warehouseId, itemId } }, select: { id: true } }),
        ]);
        if (!warehouse || !item) throw new NotFoundException('Select a valid item and warehouse.');
        if (item.itemType && item.itemType !== 'Goods') throw new BadRequestException('Opening stock applies to goods items only.');
        if (existing) await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "warehouse_stock_openings" WHERE "id" = ${existing.id} FOR UPDATE`);
        const snapshot = await getWarehouseStockSnapshot(tx, companyId);
        const delivered = snapshot.movements
          .filter((movement) => movement.warehouseId === dto.warehouseId && movement.itemId === dto.itemId)
          .reduce((sum, movement) => sum.plus(movement.quantityOutExact), new Prisma.Decimal(0));
        if (quantity.lt(delivered)) throw new BadRequestException('Opening stock cannot be less than the quantity already delivered.');
        await tx.warehouseStockOpening.upsert({
          where: { companyId_warehouseId_itemId: { companyId, warehouseId, itemId } },
          create: { companyId, warehouseId, itemId, quantity, createdByUserId: user.id },
          update: { quantity, updatedByUserId: user.id },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return this.findAll(user);
  }
}
