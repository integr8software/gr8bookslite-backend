import { BadRequestException, Body, Controller, ForbiddenException, Param, Post, UseGuards } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { AccessControlService } from '../../../common/access/access-control.service';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { JwtAuthGuard } from '../../../core/auth/guards/jwt-auth.guard';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { ApproveReceivingReportStockDto } from './dto/approve-receiving-report-stock.dto';

@UseGuards(JwtAuthGuard)
@Controller({ path: 'inventory/receiving-report', version: '1' })
export class ReceivingReportStockController {
  constructor(
    private readonly prisma: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly access: AccessControlService,
  ) {}

  @Post(':id/approve-stock')
  async approve(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ApproveReceivingReportStockDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    if (!this.access.hasPermission(user, 'RR', PermissionAction.UPDATE)) throw new ForbiddenException('Receiving Report approval access is required.');
    if (!id || id.length > 100 || dto.lines.length === 0) throw new BadRequestException('A Receiving Report with stock lines is required.');
    const receivedAt = new Date(dto.documentDate);
    await this.prisma.persistence.$transaction(
      async (tx) => {
        const existing = await tx.inventoryStockBatch.findFirst({ where: { companyId, sourceRecordId: id } });
        if (existing) return;
        let created = 0;
        for (const line of dto.lines) {
          const raw = line.quantity.replaceAll(',', '').trim();
          if (!/^\d+(?:\.\d{1,4})?$/.test(raw)) throw new BadRequestException('Receiving quantities must have up to four decimal places.');
          const qty = new Prisma.Decimal(raw);
          if (qty.isZero()) continue;
          const itemCode = line.itemCode.trim();
          const warehouse = line.warehouse.trim();
          if (!itemCode || !warehouse || !line.id.trim())
            throw new BadRequestException('Every received stock line needs an item code, warehouse, and line ID.');
          await tx.inventoryStockBatch.create({
            data: { companyId, sourceRecordId: id, sourceLineId: line.id, itemCode, warehouse, receivedAt, quantityReceived: qty, quantityRemaining: qty },
          });
          created += 1;
        }
        if (!created) throw new BadRequestException('Receiving Report must contain a positive stock quantity.');
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return { message: 'Receiving Report stock approved.' };
  }
}
