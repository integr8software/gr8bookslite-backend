import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { ensureActiveCompanyAccess, ensureActiveCompanyAdminAccess, getActiveCompanyId } from '../../../common/utils/module-access.util';
import { PrismaService } from '../../../prisma/prisma.service';
import type { PreviewCustomizedReportDto } from './dto/preview-customized-report.dto';
import type { SaveCustomizedReportLayoutDto } from './dto/save-customized-report-layout.dto';

const PurchaseRequestReportModuleCode = 'PR';
const MaxLayoutBytes = 1_000_000;

@Injectable()
export class CustomizedReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async findLayout(user: AuthUser, moduleCode: string, requestedBranchUnitId?: number) {
    const companyId = await this.authorizeRead(user);
    const normalizedModuleCode = this.normalizeModuleCode(moduleCode);
    const branchUnitId = await this.resolveBranchUnitId(companyId, requestedBranchUnitId);
    const layout = await this.prisma.customizedReportLayout.findUnique({
      where: {
        companyId_branchUnitId_moduleCode: {
          companyId,
          branchUnitId,
          moduleCode: normalizedModuleCode,
        },
      },
    });

    if (!layout) {
      throw new NotFoundException(`No customized report layout exists for module '${normalizedModuleCode}'.`);
    }

    return { report: this.mapLayout(layout) };
  }

  async saveLayout(user: AuthUser, moduleCode: string, dto: SaveCustomizedReportLayoutDto) {
    const companyId = await this.authorizeWrite(user);
    const normalizedModuleCode = this.normalizeModuleCode(moduleCode);
    await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    this.validateLayout(dto.layout);

    const saved = await this.prisma.customizedReportLayout.upsert({
      where: {
        companyId_branchUnitId_moduleCode: {
          companyId,
          branchUnitId: dto.branchUnitId,
          moduleCode: normalizedModuleCode,
        },
      },
      create: {
        companyId,
        branchUnitId: dto.branchUnitId,
        moduleCode: normalizedModuleCode,
        layout: dto.layout as Prisma.InputJsonValue,
      },
      update: {
        layout: dto.layout as Prisma.InputJsonValue,
        version: { increment: 1 },
      },
    });

    return { report: this.mapLayout(saved) };
  }

  async getPurchaseRequestPreview(user: AuthUser, moduleCode: string, dto: PreviewCustomizedReportDto) {
    const companyId = await this.authorizeRead(user);
    const normalizedModuleCode = this.normalizeModuleCode(moduleCode);
    const requestId = BigInt(dto.purchaseRequestId);
    const purchaseRequest = await this.prisma.purchaseRequest.findFirst({
      where: { id: requestId, companyId, deletedAt: null },
      include: {
        branchUnit: true,
        company: true,
        entries: {
          include: { responsibilityCenter: true },
          orderBy: { lineNo: 'asc' },
        },
      },
    });

    if (!purchaseRequest) {
      throw new NotFoundException('Purchase request not found.');
    }

    if (dto.branchUnitId && dto.branchUnitId !== purchaseRequest.branchUnitId) {
      throw new BadRequestException('The selected branch does not match the purchase request.');
    }

    const layout = await this.prisma.customizedReportLayout.findUnique({
      where: {
        companyId_branchUnitId_moduleCode: {
          companyId,
          branchUnitId: purchaseRequest.branchUnitId,
          moduleCode: normalizedModuleCode,
        },
      },
    });

    if (!layout) {
      throw new NotFoundException(`No customized report layout exists for module '${normalizedModuleCode}'.`);
    }

    return {
      moduleCode: normalizedModuleCode,
      layout: this.mapLayout(layout),
      data: this.mapPurchaseRequestData(purchaseRequest),
    };
  }

  private async authorizeRead(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await ensureActiveCompanyAccess(this.prisma, user, companyId);
    return companyId;
  }

  private async authorizeWrite(user: AuthUser) {
    const companyId = await this.authorizeRead(user);
    await ensureActiveCompanyAdminAccess(this.prisma, user, companyId, 'You do not have permission to manage customized reports.');
    return companyId;
  }

  private normalizeModuleCode(moduleCode: string) {
    const normalized = moduleCode.trim().toUpperCase();
    if (normalized !== PurchaseRequestReportModuleCode) {
      throw new BadRequestException(`Customized report module '${normalized}' is not implemented yet. Only PR is supported.`);
    }

    return normalized;
  }

  private async resolveBranchUnitId(companyId: number, requestedBranchUnitId?: number) {
    const branch = await this.prisma.companyUnit.findFirst({
      where: {
        companyId,
        ...(requestedBranchUnitId ? { id: requestedBranchUnitId } : {}),
        isActive: true,
      },
      orderBy: { id: 'asc' },
      select: { id: true },
    });

    if (!branch) {
      throw new BadRequestException('Select a valid active branch for this customized report.');
    }

    return branch.id;
  }

  private validateLayout(layout: Record<string, unknown>) {
    const serialized = JSON.stringify(layout);
    if (!serialized || Buffer.byteLength(serialized, 'utf8') > MaxLayoutBytes) {
      throw new BadRequestException('Customized report layout is too large.');
    }

    if (!Array.isArray(layout.fields) || !Array.isArray(layout.lines)) {
      throw new BadRequestException('Customized report layout must include fields and lines arrays.');
    }
  }

  private mapLayout(layout: {
    id: bigint;
    companyId: number;
    branchUnitId: number;
    moduleCode: string;
    layout: Prisma.JsonValue;
    version: number;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: layout.id.toString(),
      companyId: layout.companyId,
      branchUnitId: layout.branchUnitId,
      moduleCode: layout.moduleCode,
      layout: layout.layout as Record<string, unknown>,
      version: layout.version,
      createdAt: layout.createdAt.toISOString(),
      updatedAt: layout.updatedAt.toISOString(),
    };
  }

  private mapPurchaseRequestData(record: {
    transNo: string;
    prDate: Date;
    partyCodeSnapshot: string;
    partyNameSnapshot: string;
    vendorAddress: string | null;
    projectCodeSnapshot: string | null;
    projectNameSnapshot: string | null;
    purchaseType: string;
    forDepartment: string | null;
    remarks: string | null;
    currencyCode: string;
    exchangeRate: Prisma.Decimal;
    branchUnit: { name: string };
    company: { name: string; address: string | null; contactNumber: string | null; tin: string | null; logoPublicUrl: string | null };
    entries: Array<{
      itemCode: string | null;
      barcode: string | null;
      description: string;
      uom: string | null;
      qty: Prisma.Decimal;
      cost: Prisma.Decimal;
      responsibilityCenterName: string | null;
      responsibilityCenter: { name: string } | null;
    }>;
  }) {
    const items = record.entries.map((entry) => {
      const qty = Number(entry.qty);
      const cost = Number(entry.cost);
      const amount = qty * cost;
      const itemCode = entry.itemCode ?? '';
      const description = entry.description;
      const costCenter = entry.responsibilityCenter?.name ?? entry.responsibilityCenterName ?? '';

      return {
        account: itemCode,
        payee: record.partyNameSnapshot,
        particulars: description,
        costCenter,
        debit: amount,
        credit: 0,
        itemCode,
        barcode: entry.barcode ?? '',
        description,
        qty,
        quantity: qty,
        uom: entry.uom ?? '',
        unitCost: cost,
        cost,
        amount,
      };
    });

    const totalAmount = items.reduce((total, item) => total + item.amount, 0);

    return {
      companyName: record.company.name,
      companyAddress: record.company.address ?? '',
      telephoneNo: record.company.contactNumber ?? '',
      vatRegTin: record.company.tin ?? '',
      reportTitle: 'PURCHASE REQUEST',
      documentNo: record.transNo,
      documentDate: record.prDate.toISOString().slice(0, 10),
      partyCode: record.partyCodeSnapshot,
      partyName: record.partyNameSnapshot,
      address: record.vendorAddress ?? '',
      purchaseType: record.purchaseType,
      projectCode: record.projectCodeSnapshot ?? '',
      projectName: record.projectNameSnapshot ?? '',
      purpose: record.forDepartment ?? '',
      remarks: record.remarks ?? '',
      warehouse: record.branchUnit.name,
      currency: record.currencyCode,
      exchangeRate: Number(record.exchangeRate),
      preparedBy: '',
      verifiedBy: '',
      approvedBy: '',
      totalAmount,
      totalCredit: 0,
      items,
    };
  }
}
