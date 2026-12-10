import { derivePaymentVoucherSourceModule, PaymentVoucherSourceModuleLabels } from '../../cash-disbursements/cash-voucher/utils/payment-voucher-source';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import type { PreviewCustomizedReportDto } from './dto/preview-customized-report.dto';
import type { SaveCustomizedReportLayoutDto } from './dto/save-customized-report-layout.dto';
import { toManilaDateTimeValue } from '../../cash-disbursements/request-for-payment/utils/request-for-payment-date-needed.util';

const PurchaseRequestReportModuleCode = 'PR';
const PurchaseOrderReportModuleCode = 'PO';
const AccountsPayableVoucherReportModuleCode = 'APV';
const CashVoucherReportModuleCode = 'CV';
const DisbursementVoucherReportModuleCode = 'DV';
const SalesQuotationReportModuleCode = 'SQ';
const CashAdvanceReportModuleCode = 'CA';
const PettyCashVoucherReportModuleCode = 'PCV';
const PettyCashReplenishmentReportModuleCode = 'PCR';
// Petty Cash and Revolving Fund count sheets (module PRCS) each keep their own layout.
const PettyCashCountSheetReportModuleCode = 'PCCS';
const RevolvingFundCountSheetReportModuleCode = 'RFCS';
const CountSheetFundTypesByReportModuleCode: Record<string, string> = {
  [PettyCashCountSheetReportModuleCode]: 'PETTY_CASH',
  [RevolvingFundCountSheetReportModuleCode]: 'REVOLVING_FUND',
};
const RevolvingFundReportModuleCode = 'RF';
const RevolvingFundReplenishmentReportModuleCode = 'RFR';
const RequestForPaymentReportModuleCode = 'RFP';
const AdvancesToSuppliersReportModuleCode = 'ATS';

const SupportedReportModuleCodes = new Set([
  SalesQuotationReportModuleCode,
  PurchaseRequestReportModuleCode,
  PurchaseOrderReportModuleCode,
  AccountsPayableVoucherReportModuleCode,
  CashVoucherReportModuleCode,
  CashAdvanceReportModuleCode,
  PettyCashVoucherReportModuleCode,
  PettyCashReplenishmentReportModuleCode,
  PettyCashCountSheetReportModuleCode,
  RevolvingFundCountSheetReportModuleCode,
  RevolvingFundReportModuleCode,
  RevolvingFundReplenishmentReportModuleCode,
  RequestForPaymentReportModuleCode,
  AdvancesToSuppliersReportModuleCode,
  DisbursementVoucherReportModuleCode,
]);
const MaxLayoutBytes = 1_000_000;

export type ReportCompany = {
  name: string;
  address?: string | null;
  tin?: string | null;
  contactNumber?: string | null;
  email?: string | null;
  website?: string | null;
  logoPublicUrl?: string | null;
  baseCurrencyCode?: string | null;
};

@Injectable()
export class CustomizedReportsService {
  private get prisma() {
    return this.prismaProvider?.persistence ?? (this.prismaProvider as unknown as BooksPrismaService['persistence']);
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
  ) {}

  private async getCompanyProfile(companyId: number): Promise<ReportCompany> {
    const company = await this.core.findFirstCompany({
      where: { id: companyId },
      select: {
        id: true,
        name: true,
        address: true,
        tin: true,
        contactNumber: true,
        email: true,
        logoPublicUrl: true,
        baseCurrencyCode: true,
      },
    });
    return (
      company ?? {
        name: '',
        address: '',
        tin: '',
        contactNumber: '',
        email: '',
        website: '',
        logoPublicUrl: '',
        baseCurrencyCode: 'PHP',
      }
    );
  }

  private async getBranchUnit(branchUnitId: number | null | undefined): Promise<{ name: string } | null> {
    if (!branchUnitId) return null;
    return this.core.findFirstCompanyUnit({
      where: { id: branchUnitId },
      select: { name: true },
    });
  }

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
      if (
        normalizedModuleCode === PettyCashReplenishmentReportModuleCode ||
        normalizedModuleCode === PettyCashVoucherReportModuleCode ||
        normalizedModuleCode === SalesQuotationReportModuleCode ||
        normalizedModuleCode in CountSheetFundTypesByReportModuleCode
      ) {
        return { report: null };
      }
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

  async getPreview(user: AuthUser, moduleCode: string, dto: PreviewCustomizedReportDto) {
    const companyId = await this.authorizeRead(user);
    const normalizedModuleCode = this.normalizeModuleCode(moduleCode);
    if (normalizedModuleCode === SalesQuotationReportModuleCode) {
      return this.getSalesQuotationPreview(companyId, normalizedModuleCode, dto);
    }
    if (normalizedModuleCode === DisbursementVoucherReportModuleCode) {
      return this.getDisbursementVoucherPreview(companyId, normalizedModuleCode, dto);
    }
    if (normalizedModuleCode === AccountsPayableVoucherReportModuleCode) {
      return this.getAccountsPayableVoucherPreview(companyId, normalizedModuleCode, dto);
    }
    if (normalizedModuleCode === PurchaseOrderReportModuleCode) {
      return this.getPurchaseOrderPreview(companyId, normalizedModuleCode, dto);
    }
    if (normalizedModuleCode === PurchaseRequestReportModuleCode) {
      return this.getPurchaseRequestPreview(companyId, normalizedModuleCode, dto);
    }
    if (normalizedModuleCode === CashVoucherReportModuleCode) {
      return this.getCashVoucherPreview(companyId, normalizedModuleCode, dto);
    }
    if (normalizedModuleCode === CashAdvanceReportModuleCode) {
      return this.getCashAdvancePreview(companyId, normalizedModuleCode, dto);
    }
    if (normalizedModuleCode === PettyCashVoucherReportModuleCode) {
      return this.getPettyCashVoucherPreview(companyId, normalizedModuleCode, dto);
    }
    if (normalizedModuleCode === PettyCashReplenishmentReportModuleCode) {
      return this.getPettyCashReplenishmentPreview(companyId, normalizedModuleCode, dto);
    }
    if (normalizedModuleCode in CountSheetFundTypesByReportModuleCode) {
      return this.getPcfRfCountSheetPreview(companyId, normalizedModuleCode, dto);
    }
    if (normalizedModuleCode === RevolvingFundReportModuleCode) {
      return this.getRevolvingFundPreview(companyId, normalizedModuleCode, dto);
    }
    if (normalizedModuleCode === RevolvingFundReplenishmentReportModuleCode) {
      return this.getRevolvingFundReplenishmentPreview(companyId, normalizedModuleCode, dto);
    }
    if (normalizedModuleCode === RequestForPaymentReportModuleCode) {
      return this.getRequestForPaymentPreview(companyId, normalizedModuleCode, dto);
    }
    if (normalizedModuleCode === AdvancesToSuppliersReportModuleCode) {
      return this.getAdvancesToSuppliersPreview(companyId, normalizedModuleCode, dto);
    }
    throw new BadRequestException(`Live transaction preview is not implemented for module '${normalizedModuleCode}'.`);
  }

  private async getCashVoucherPreview(companyId: number, moduleCode: string, dto: PreviewCustomizedReportDto) {
    const voucherId = this.parseTransactionId(dto.cashVoucherId, 'cashVoucherId');
    const voucher = await this.prisma.cashVoucher.findFirst({
      where: { id: voucherId, companyId, deletedAt: null },
      include: {
        details: { orderBy: { lineNumber: 'asc' }, include: { vatTypeTax: true, atcTax: true } },
      },
    });

    if (!voucher) {
      throw new NotFoundException('Cash voucher not found.');
    }
    if (!voucher.branchUnitId) {
      throw new BadRequestException('The cash voucher has no branch assigned.');
    }
    if (dto.branchUnitId && dto.branchUnitId !== voucher.branchUnitId) {
      throw new BadRequestException('The selected branch does not match the cash voucher.');
    }

    const layout = await this.prisma.customizedReportLayout.findUnique({
      where: { companyId_branchUnitId_moduleCode: { companyId, branchUnitId: voucher.branchUnitId, moduleCode } },
    });
    if (!layout) {
      throw new NotFoundException(`No customized report layout exists for module '${moduleCode}'.`);
    }

    const company = (voucher as any).company ?? (await this.getCompanyProfile(companyId));

    return {
      moduleCode,
      layout: this.mapLayout(layout),
      data: this.mapCashVoucherData({ ...voucher, company }),
    };
  }

  private async getCashAdvancePreview(companyId: number, moduleCode: string, dto: PreviewCustomizedReportDto) {
    const advanceId = this.parseTransactionId(dto.cashAdvanceId, 'cashAdvanceId');
    const advance = await this.prisma.cashAdvance.findFirst({
      where: { id: advanceId, companyId, deletedAt: null },
    });

    if (!advance) {
      throw new NotFoundException('Cash advance not found.');
    }
    if (!advance.branchUnitId) {
      throw new BadRequestException('The cash advance has no branch assigned.');
    }
    if (dto.branchUnitId && dto.branchUnitId !== advance.branchUnitId) {
      throw new BadRequestException('The selected branch does not match the cash advance.');
    }

    const layout = await this.prisma.customizedReportLayout.findUnique({
      where: { companyId_branchUnitId_moduleCode: { companyId, branchUnitId: advance.branchUnitId, moduleCode } },
    });
    if (!layout) {
      throw new NotFoundException(`No customized report layout exists for module '${moduleCode}'.`);
    }

    const company = (advance as any).company ?? (await this.getCompanyProfile(companyId));

    return {
      moduleCode,
      layout: this.mapLayout(layout),
      data: this.mapCashAdvanceData({ ...advance, company }),
    };
  }

  private async getPettyCashVoucherPreview(companyId: number, moduleCode: string, dto: PreviewCustomizedReportDto) {
    const voucherId = this.parseTransactionId(dto.pettyCashVoucherId, 'pettyCashVoucherId');
    const voucher = await this.prisma.pettyCashVoucher.findFirst({
      where: { id: voucherId, companyId, deletedAt: null },
      include: {
        details: { orderBy: { lineNumber: 'asc' }, include: { vatTypeTax: true, atcTax: true } },
      },
    });

    if (!voucher) {
      throw new NotFoundException('Petty cash voucher not found.');
    }
    if (!voucher.branchUnitId) {
      throw new BadRequestException('The petty cash voucher has no branch assigned.');
    }
    if (dto.branchUnitId && dto.branchUnitId !== voucher.branchUnitId) {
      throw new BadRequestException('The selected branch does not match the petty cash voucher.');
    }

    const layout = await this.prisma.customizedReportLayout.findUnique({
      where: { companyId_branchUnitId_moduleCode: { companyId, branchUnitId: voucher.branchUnitId, moduleCode } },
    });
    if (!layout) {
      throw new NotFoundException(`No customized report layout exists for module '${moduleCode}'.`);
    }

    const company = (voucher as any).company ?? (await this.getCompanyProfile(companyId));

    return {
      moduleCode,
      layout: this.mapLayout(layout),
      data: this.mapPettyCashVoucherData({ ...voucher, company }),
    };
  }

  private async getPettyCashReplenishmentPreview(companyId: number, moduleCode: string, dto: PreviewCustomizedReportDto) {
    const replenishmentId = this.parseTransactionId(dto.pettyCashReplenishmentId, 'pettyCashReplenishmentId');
    const replenishment = await this.prisma.pettyCashReplenishment.findFirst({
      where: { id: replenishmentId, companyId, deletedAt: null },
      include: {
        details: { orderBy: { lineNumber: 'asc' } },
      },
    });

    if (!replenishment) {
      throw new NotFoundException('Petty cash replenishment not found.');
    }
    const branchUnitId = replenishment.branchUnitId ?? (await this.resolveBranchUnitId(companyId, dto.branchUnitId));
    if (dto.branchUnitId && dto.branchUnitId !== branchUnitId) {
      throw new BadRequestException('The selected branch does not match the petty cash replenishment.');
    }

    const layout = await this.prisma.customizedReportLayout.findUnique({
      where: { companyId_branchUnitId_moduleCode: { companyId, branchUnitId, moduleCode } },
    });
    if (!layout) {
      throw new NotFoundException(`No customized report layout exists for module '${moduleCode}'.`);
    }

    const company = (replenishment as any).company ?? (await this.getCompanyProfile(companyId));

    return {
      moduleCode,
      layout: this.mapLayout(layout),
      data: this.mapPettyCashReplenishmentData({ ...replenishment, company }),
    };
  }

  private async getPcfRfCountSheetPreview(companyId: number, moduleCode: string, dto: PreviewCustomizedReportDto) {
    const sheetId = this.parseTransactionId(dto.pcfRfCountSheetId, 'pcfRfCountSheetId');
    const sheet = await this.prisma.pcfRfCountSheet.findFirst({
      where: { id: sheetId, companyId, deletedAt: null },
      include: {
        denominations: { orderBy: { sortOrder: 'asc' } },
        checks: { orderBy: { sortOrder: 'asc' } },
        vouchers: { orderBy: { sortOrder: 'asc' } },
      },
    });

    if (!sheet) {
      throw new NotFoundException('PCF/RF Count Sheet not found.');
    }
    if (sheet.fundType !== CountSheetFundTypesByReportModuleCode[moduleCode]) {
      throw new BadRequestException(`The count sheet fund type does not match report '${moduleCode}'.`);
    }
    const branchUnitId = sheet.branchUnitId ?? (await this.resolveBranchUnitId(companyId, dto.branchUnitId));
    if (dto.branchUnitId && dto.branchUnitId !== branchUnitId) {
      throw new BadRequestException('The selected branch does not match the PCF/RF Count Sheet.');
    }

    const layout = await this.prisma.customizedReportLayout.findUnique({
      where: { companyId_branchUnitId_moduleCode: { companyId, branchUnitId, moduleCode } },
    });
    if (!layout) {
      throw new NotFoundException(`No customized report layout exists for module '${moduleCode}'.`);
    }

    const company = (sheet as any).company ?? (await this.getCompanyProfile(companyId));
    // Typed signatories were removed: Prepared By is the creator and Approved By the approver; Witnessed By stays blank for signing.
    const actorIds = [sheet.createdByUserId, sheet.approvedByUserId].filter((userId): userId is number => typeof userId === 'number');
    const actors = new Map((actorIds.length ? await this.core.users(actorIds) : []).map((actor) => [actor.id, actor.name]));
    const actorName = (userId: number | null) => (userId ? (actors.get(userId) ?? '') : '');

    return {
      moduleCode,
      layout: this.mapLayout(layout),
      data: this.mapPcfRfCountSheetData({
        ...sheet,
        company,
        preparedByName: actorName(sheet.createdByUserId),
        approvedByName: actorName(sheet.approvedByUserId),
      }),
    };
  }

  private async getRevolvingFundPreview(companyId: number, moduleCode: string, dto: PreviewCustomizedReportDto) {
    const fundId = this.parseTransactionId(dto.revolvingFundId, 'revolvingFundId');
    const fund = await this.prisma.revolvingFund.findFirst({
      where: { id: fundId, companyId, deletedAt: null },
      include: {
        details: { orderBy: { lineNumber: 'asc' }, include: { vatTypeTax: true, atcTax: true } },
      },
    });

    if (!fund) {
      throw new NotFoundException('Revolving fund not found.');
    }
    if (!fund.branchUnitId) {
      throw new BadRequestException('The revolving fund has no branch assigned.');
    }
    if (dto.branchUnitId && dto.branchUnitId !== fund.branchUnitId) {
      throw new BadRequestException('The selected branch does not match the revolving fund.');
    }

    const layout = await this.prisma.customizedReportLayout.findUnique({
      where: { companyId_branchUnitId_moduleCode: { companyId, branchUnitId: fund.branchUnitId, moduleCode } },
    });
    if (!layout) {
      throw new NotFoundException(`No customized report layout exists for module '${moduleCode}'.`);
    }

    const company = (fund as any).company ?? (await this.getCompanyProfile(companyId));

    return {
      moduleCode,
      layout: this.mapLayout(layout),
      data: this.mapRevolvingFundData({ ...fund, company }),
    };
  }

  private async getRevolvingFundReplenishmentPreview(companyId: number, moduleCode: string, dto: PreviewCustomizedReportDto) {
    const replenishmentId = this.parseTransactionId(dto.revolvingFundReplenishmentId, 'revolvingFundReplenishmentId');
    const replenishment = await this.prisma.revolvingFundReplenishment.findFirst({
      where: { id: replenishmentId, companyId, deletedAt: null },
      include: {
        details: { orderBy: { lineNumber: 'asc' } },
      },
    });

    if (!replenishment) {
      throw new NotFoundException('Revolving fund replenishment not found.');
    }
    if (!replenishment.branchUnitId) {
      throw new BadRequestException('The revolving fund replenishment has no branch assigned.');
    }
    if (dto.branchUnitId && dto.branchUnitId !== replenishment.branchUnitId) {
      throw new BadRequestException('The selected branch does not match the revolving fund replenishment.');
    }

    const layout = await this.prisma.customizedReportLayout.findUnique({
      where: { companyId_branchUnitId_moduleCode: { companyId, branchUnitId: replenishment.branchUnitId, moduleCode } },
    });
    if (!layout) {
      throw new NotFoundException(`No customized report layout exists for module '${moduleCode}'.`);
    }

    const company = (replenishment as any).company ?? (await this.getCompanyProfile(companyId));

    return {
      moduleCode,
      layout: this.mapLayout(layout),
      data: this.mapRevolvingFundReplenishmentData({ ...replenishment, company }),
    };
  }

  private async getRequestForPaymentPreview(companyId: number, moduleCode: string, dto: PreviewCustomizedReportDto) {
    const requestId = this.parseTransactionId(dto.requestForPaymentId, 'requestForPaymentId');
    const request = await this.prisma.requestForPayment.findFirst({
      where: { id: requestId, companyId, deletedAt: null },
      include: {
        details: { orderBy: { lineNumber: 'asc' } },
      },
    });

    if (!request) {
      throw new NotFoundException('Request for payment not found.');
    }
    if (!request.branchUnitId) {
      throw new BadRequestException('The request for payment has no branch assigned.');
    }
    if (dto.branchUnitId && dto.branchUnitId !== request.branchUnitId) {
      throw new BadRequestException('The selected branch does not match the request for payment.');
    }

    const layout = await this.prisma.customizedReportLayout.findUnique({
      where: { companyId_branchUnitId_moduleCode: { companyId, branchUnitId: request.branchUnitId, moduleCode } },
    });
    if (!layout) {
      throw new NotFoundException(`No customized report layout exists for module '${moduleCode}'.`);
    }

    const company = (request as any).company ?? (await this.getCompanyProfile(companyId));

    return {
      moduleCode,
      layout: this.mapLayout(layout),
      data: this.mapRequestForPaymentData({ ...request, company }),
    };
  }

  private async getAdvancesToSuppliersPreview(companyId: number, moduleCode: string, dto: PreviewCustomizedReportDto) {
    const advanceId = this.parseTransactionId(dto.advancesToSuppliersId, 'advancesToSuppliersId');
    const advance = await this.prisma.advancesToSupplier.findFirst({
      where: { id: advanceId, companyId, deletedAt: null },
    });

    if (!advance) {
      throw new NotFoundException('Advance to supplier not found.');
    }
    if (!advance.branchUnitId) {
      throw new BadRequestException('The advance to supplier has no branch assigned.');
    }
    if (dto.branchUnitId && dto.branchUnitId !== advance.branchUnitId) {
      throw new BadRequestException('The selected branch does not match the advance to supplier.');
    }

    const layout = await this.prisma.customizedReportLayout.findUnique({
      where: { companyId_branchUnitId_moduleCode: { companyId, branchUnitId: advance.branchUnitId, moduleCode } },
    });
    if (!layout) {
      throw new NotFoundException(`No customized report layout exists for module '${moduleCode}'.`);
    }

    const company = (advance as any).company ?? (await this.getCompanyProfile(companyId));

    return {
      moduleCode,
      layout: this.mapLayout(layout),
      data: this.mapAdvancesToSuppliersData({ ...advance, company }),
    };
  }

  private async getSalesQuotationPreview(companyId: number, moduleCode: string, dto: PreviewCustomizedReportDto) {
    const branchUnitId = await this.resolveBranchUnitId(companyId, dto.branchUnitId);
    const layout = await this.prisma.customizedReportLayout.findUnique({
      where: { companyId_branchUnitId_moduleCode: { companyId, branchUnitId, moduleCode } },
    });
    if (!layout) {
      throw new NotFoundException(`No customized report layout exists for module '${moduleCode}'.`);
    }

    // SQ records currently live in the browser. The caller supplies the already mapped
    // report payload; the server owns only the branch-scoped layout until SQ is persisted.
    const data = dto.salesQuotationData;
    if (!data || !Array.isArray(data.items) || JSON.stringify(data).length > 100_000) {
      throw new BadRequestException('A valid salesQuotationData payload is required for SQ preview.');
    }
    return { moduleCode, layout: this.mapLayout(layout), data };
  }

  private async getDisbursementVoucherPreview(companyId: number, moduleCode: string, dto: PreviewCustomizedReportDto) {
    const voucherId = this.parseTransactionId(dto.disbursementVoucherId, 'disbursementVoucherId');
    const voucher = await this.prisma.disbursementVoucher.findFirst({
      where: { id: voucherId, companyId, deletedAt: null },
      include: { party: true, details: { orderBy: { lineNumber: 'asc' } }, cashAdvanceSettlementDocument: { select: { purpose: true, cashAdvanceId: true } } },
    });
    if (!voucher) throw new NotFoundException('Disbursement voucher not found.');
    if (dto.branchUnitId && dto.branchUnitId !== voucher.branchUnitId) {
      throw new BadRequestException('The selected branch does not match the disbursement voucher.');
    }
    const branchUnitId = await this.resolveBranchUnitId(companyId, voucher.branchUnitId ?? undefined);
    const layout = await this.prisma.customizedReportLayout.findUnique({
      where: { companyId_branchUnitId_moduleCode: { companyId, branchUnitId, moduleCode } },
    });
    if (!layout) throw new NotFoundException(`No customized report layout exists for module '${moduleCode}'.`);
    const payment =
      voucher.paymentDetails && typeof voucher.paymentDetails === 'object' && !Array.isArray(voucher.paymentDetails)
        ? (voucher.paymentDetails as Record<string, unknown>)
        : {};
    const paymentText = (key: string) => (typeof payment[key] === 'string' ? payment[key] : '');
    const party =
      (voucher.party && !voucher.party.deletedAt ? voucher.party : null) ??
      (voucher.partyCodeSnapshot
        ? await this.prisma.party.findFirst({
            where: { companyId, partyCodeNo: voucher.partyCodeSnapshot, deletedAt: null },
          })
        : null);
    const currentPartyName =
      party?.classification === 'NON_INDIVIDUAL'
        ? party.partyName?.trim()
        : [party?.firstName, party?.middleName, party?.lastName, party?.suffixName].filter(Boolean).join(' ').trim();
    const partyName = currentPartyName || party?.partyName?.trim() || party?.tradeName?.trim() || voucher.partyNameSnapshot;
    const totalDebit = voucher.details.reduce((sum, item) => sum + Number(item.debit), 0);
    const totalCredit = voucher.details.reduce((sum, item) => sum + Number(item.credit), 0);
    const variance = Math.abs(totalDebit - totalCredit);
    const formatAmount = (amount: number) => amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const company = (voucher as any).company ?? (await this.getCompanyProfile(companyId));
    return {
      moduleCode,
      layout: this.mapLayout(layout),
      data: {
        companyName: company.name,
        companyAddress: company.address ?? '',
        companyTin: company.tin ?? '',
        companyContactLine: [company.contactNumber, company.website].filter(Boolean).join('  |  '),
        companyWebsite: company.website ?? '',
        companyTagline: '',
        logoImageUrl: company.logoPublicUrl ?? '',
        reportTitle: 'DISBURSEMENT VOUCHER',
        documentSubtitle: voucher.details.find((item) => item.disbursementTypeSnapshot)?.disbursementTypeSnapshot ?? '',
        documentNo: voucher.temporaryTransactionNo ?? voucher.transactionNo,
        documentDate: voucher.documentDate.toISOString().slice(0, 10),
        checkDmNo: paymentText('checkNo') || paymentText('paymentReferenceNo'),
        checkDmDate: paymentText('checkDate'),
        status: voucher.status,
        partyName,
        referenceModule: (() => {
          const reimbursementId =
            voucher.cashAdvanceSettlementDocument?.purpose === 'REIMBURSEMENT' ? voucher.cashAdvanceSettlementDocument.cashAdvanceId : null;
          const module = derivePaymentVoucherSourceModule(voucher.details, reimbursementId, voucher.fundId);
          return module ? PaymentVoucherSourceModuleLabels[module] : '';
        })(),
        refNo: voucher.voucherReferenceNoSnapshot ?? '',
        invoiceReferenceNo: voucher.invoiceReferenceNoSnapshot ?? '',
        paymentType: voucher.paymentMethod,
        paymentFrom: [paymentText('bankName'), paymentText('bankBranch')].filter(Boolean).join(' - ') || paymentText('bankAccountName'),
        currencyDetails: `${voucher.currencyCode} / Rate ${voucher.exchangeRate.toString()}`,
        projectAndCostCenter: voucher.projectNameSnapshot ?? '',
        totalDebit: formatAmount(totalDebit),
        totalCredit: formatAmount(totalCredit),
        balanceStatus: variance < 0.005 ? 'BALANCED' : 'UNBALANCED',
        variance: `Variance: ${formatAmount(variance)}`,
        amountInWords: '',
        preparedBy: voucher.preparedBy ?? '',
        verifiedBy: '',
        approvedBy: '',
        remarks: voucher.remarks ?? '',
        generatedAt: new Date().toISOString(),
        referenceCodeImage: '',
        items: voucher.details.map((item) => ({
          lineNo: item.lineNumber,
          accountCode: item.accountCodeSnapshot,
          accountName: item.accountTitleSnapshot,
          account: [item.accountCodeSnapshot, item.accountTitleSnapshot].filter(Boolean).join(' - '),
          payee: item.partyNameSnapshot ?? partyName,
          particulars: item.particulars ?? '',
          costCenter: [item.responsibilityCenterSnapshot, voucher.projectNameSnapshot].filter(Boolean).join(' / '),
          debit: Number(item.debit) ? formatAmount(Number(item.debit)) : '',
          credit: Number(item.credit) ? formatAmount(Number(item.credit)) : '',
        })),
      },
    };
  }

  private async getAccountsPayableVoucherPreview(companyId: number, moduleCode: string, dto: PreviewCustomizedReportDto) {
    const voucherId = this.parseTransactionId(dto.accountsPayableVoucherId, 'accountsPayableVoucherId');
    const voucher = await this.prisma.accountsPayableVoucher.findFirst({
      where: { apvId: voucherId, companyId, deletedAt: null },
      include: {
        term: true,
        creditAccount: true,
        details: { orderBy: { lineNumber: 'asc' } },
      },
    });

    if (!voucher) {
      throw new NotFoundException('Accounts payable voucher not found.');
    }
    if (dto.branchUnitId && dto.branchUnitId !== voucher.branchUnitId) {
      throw new BadRequestException('The selected branch does not match the accounts payable voucher.');
    }

    const layout = await this.prisma.customizedReportLayout.findUnique({
      where: { companyId_branchUnitId_moduleCode: { companyId, branchUnitId: voucher.branchUnitId, moduleCode } },
    });
    if (!layout) {
      throw new NotFoundException(`No customized report layout exists for module '${moduleCode}'.`);
    }

    const journalHeaders = await this.prisma.journalEntryHeader.findMany({
      where: { companyId, referenceId: voucher.apvId, referenceType: AccountsPayableVoucherReportModuleCode },
      include: { details: { orderBy: { lineNumber: 'asc' } } },
      orderBy: { id: 'asc' },
    });

    const company = (voucher as any).company ?? (await this.getCompanyProfile(companyId));
    const branchUnit = (voucher as any).branchUnit ?? (await this.getBranchUnit(voucher.branchUnitId));

    return {
      moduleCode,
      layout: this.mapLayout(layout),
      data: this.mapAccountsPayableVoucherData({ ...voucher, company, branchUnit }, journalHeaders),
    };
  }

  private async getPurchaseRequestPreview(companyId: number, moduleCode: string, dto: PreviewCustomizedReportDto) {
    const requestId = this.parseTransactionId(dto.purchaseRequestId, 'purchaseRequestId');
    const purchaseRequest = await this.prisma.purchaseRequest.findFirst({
      where: { id: requestId, companyId, deletedAt: null },
      include: {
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
          moduleCode,
        },
      },
    });

    if (!layout) {
      throw new NotFoundException(`No customized report layout exists for module '${moduleCode}'.`);
    }

    const company = (purchaseRequest as any).company ?? (await this.getCompanyProfile(companyId));
    const branchUnit = (purchaseRequest as any).branchUnit ?? (await this.getBranchUnit(purchaseRequest.branchUnitId));

    return {
      moduleCode,
      layout: this.mapLayout(layout),
      data: this.mapPurchaseRequestData({ ...purchaseRequest, company, branchUnit }),
    };
  }

  private async getPurchaseOrderPreview(companyId: number, moduleCode: string, dto: PreviewCustomizedReportDto) {
    const orderId = this.parseTransactionId(dto.purchaseOrderId, 'purchaseOrderId');
    const purchaseOrder = await this.prisma.purchaseOrder.findFirst({
      where: { id: orderId, companyId, deletedAt: null },
      include: {
        purchaseRequest: { select: { transNo: true } },
        entries: {
          include: { responsibilityCenter: true },
          orderBy: { lineNo: 'asc' },
        },
      },
    });

    if (!purchaseOrder) {
      throw new NotFoundException('Purchase order not found.');
    }

    if (dto.branchUnitId && dto.branchUnitId !== purchaseOrder.branchUnitId) {
      throw new BadRequestException('The selected branch does not match the purchase order.');
    }

    const layout = await this.prisma.customizedReportLayout.findUnique({
      where: {
        companyId_branchUnitId_moduleCode: {
          companyId,
          branchUnitId: purchaseOrder.branchUnitId,
          moduleCode,
        },
      },
    });

    if (!layout) {
      throw new NotFoundException(`No customized report layout exists for module '${moduleCode}'.`);
    }

    const company = (purchaseOrder as any).company ?? (await this.getCompanyProfile(companyId));
    const branchUnit = (purchaseOrder as any).branchUnit ?? (await this.getBranchUnit(purchaseOrder.branchUnitId));

    return {
      moduleCode,
      layout: this.mapLayout(layout),
      data: this.mapPurchaseOrderData({ ...purchaseOrder, company, branchUnit }),
    };
  }

  private async authorizeRead(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    return companyId;
  }

  private async authorizeWrite(user: AuthUser) {
    const companyId = await this.authorizeRead(user);
    await this.core.assertCompanyAdminAccess(user, companyId, 'You do not have permission to manage customized reports.');
    return companyId;
  }

  private normalizeModuleCode(moduleCode: string) {
    const normalized = moduleCode.trim().toUpperCase();
    if (!SupportedReportModuleCodes.has(normalized)) {
      throw new BadRequestException(`Customized report module '${normalized}' is not implemented yet.`);
    }

    return normalized;
  }

  private parseTransactionId(value: string | undefined, fieldName: string) {
    if (!value || !/^\d+$/.test(value) || BigInt(value) <= 0n) {
      throw new BadRequestException(`${fieldName} must be a positive integer string.`);
    }

    return BigInt(value);
  }

  private async resolveBranchUnitId(companyId: number, requestedBranchUnitId?: number) {
    const branch = await this.core.findFirstCompanyUnit({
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

  private mapCashVoucherData(
    record: Prisma.CashVoucherGetPayload<{
      include: { details: { orderBy: { lineNumber: 'asc' } } };
    }> & { company: ReportCompany },
  ) {
    const items = record.details.map((detail) => ({
      lineNo: detail.lineNumber,
      account: detail.accountCodeSnapshot,
      accountTitle: detail.accountTitleSnapshot,
      payee: detail.partyNameSnapshot ?? record.partyNameSnapshot,
      particulars: detail.particulars ?? '',
      costCenter: detail.responsibilityCenterSnapshot ?? '',
      debit: Number(detail.debit),
      credit: Number(detail.credit),
      amount: Number(detail.netPayableAmount),
      grossAmount: Number(detail.grossAmount),
      netOfVatAmount: Number(detail.netOfVatAmount),
      vatAmount: Number(detail.vatAmount),
      atcAmount: Number(detail.atcAmount),
    }));
    return {
      ...this.mapPreviewCompany(record.company),
      reportTitle: 'CASH VOUCHER',
      documentNo: record.transactionNo,
      documentDate: record.documentDate.toISOString().slice(0, 10),
      checkVoucherDate: record.documentDate.toISOString().slice(0, 10),
      checkDmNo: '',
      refNo: record.referenceNoSnapshot ?? '',
      partyName: record.partyNameSnapshot,
      projectCode: record.projectCodeSnapshot ?? '',
      projectName: record.projectNameSnapshot ?? '',
      purpose: record.remarks ?? '',
      remarks: record.remarks ?? '',
      status: record.status,
      currency: record.currencyCode,
      exchangeRate: Number(record.exchangeRate),
      preparedBy: record.preparedBy ?? '',
      verifiedBy: '',
      approvedBy: '',
      totalAmount: Number(record.amount),
      totalDebit: items.reduce((sum, item) => sum + item.debit, 0),
      totalCredit: items.reduce((sum, item) => sum + item.credit, 0),
      items,
    };
  }

  private mapCashAdvanceData(record: Prisma.CashAdvanceGetPayload<object> & { company: ReportCompany }) {
    return {
      ...this.mapPreviewCompany(record.company),
      reportTitle: 'CASH ADVANCE',
      documentNo: record.transactionNo,
      documentDate: record.documentDate.toISOString().slice(0, 10),
      liquidationDate: record.liquidationDueDate?.toISOString().slice(0, 10) ?? '',
      status: record.status,
      employeeCode: record.partyCodeSnapshot,
      partyName: record.partyNameSnapshot,
      department: '',
      position: '',
      projectCode: record.projectCodeSnapshot ?? '',
      projectName: record.projectNameSnapshot ?? '',
      accountTitle: record.accountTitleSnapshot ?? record.accountCodeSnapshot ?? '',
      costCenter: record.responsibilityCenterSnapshot ?? '',
      purpose: record.remarks ?? '',
      terms: record.liquidationTermNameSnapshot ?? '',
      attachments: '',
      currency: record.currencyCode,
      exchangeRate: Number(record.exchangeRate),
      totalAmount: Number(record.amount),
      preparedBy: '',
      verifiedBy: '',
      approvedBy: '',
      receivedBy: '',
      items: [],
    };
  }

  private mapPettyCashVoucherData(
    record: Prisma.PettyCashVoucherGetPayload<{
      include: { details: { orderBy: { lineNumber: 'asc' }; include: { vatTypeTax: true; atcTax: true } } };
    }> & { company: ReportCompany },
  ) {
    const items = record.details.map((detail) => ({
      lineNo: detail.lineNumber,
      date: detail.date?.toISOString().slice(0, 10) ?? '',
      supplierName: detail.partyNameSnapshot ?? '',
      payee: detail.partyNameSnapshot ?? record.partyNameSnapshot,
      particulars: detail.particulars ?? record.remarks ?? '',
      description: detail.particulars ?? record.remarks ?? '',
      grossAmount: Number(detail.grossAmount),
      amount: Number(detail.grossAmount),
      vatType: detail.vatTypeTax?.taxCode ?? '',
      vatRate: Number(detail.vatPercent),
      vatAmount: Number(detail.vatAmount),
      atcCode: detail.atcTax?.officialAtcCode ?? detail.atcTax?.taxCode ?? '',
      atcRate: Number(detail.atcRate),
      atcAmount: Number(detail.atcAmount),
      ewtCode: detail.atcTax?.officialAtcCode ?? detail.atcTax?.taxCode ?? '',
      ewtRate: Number(detail.atcRate),
      ewtAmount: Number(detail.atcAmount),
      netOfVat: Number(detail.netOfVatAmount),
      netOfVatAmount: Number(detail.netOfVatAmount),
      cashReleased: Number(detail.netPayableAmount),
      costCenter: detail.responsibilityCenterSnapshot ?? '',
    }));
    const totalGrossAmount = items.reduce((sum, item) => sum + item.grossAmount, 0);
    const totalVatAmount = items.reduce((sum, item) => sum + item.vatAmount, 0);
    const totalAtcAmount = items.reduce((sum, item) => sum + item.atcAmount, 0);
    const totalNetOfVatAmount = items.reduce((sum, item) => sum + item.netOfVatAmount, 0);
    const cashReleased = items.reduce((sum, item) => sum + item.cashReleased, 0);

    return {
      companyName: record.company.name,
      companyAddress: record.company.address ?? '',
      telephoneNo: record.company.contactNumber ?? '',
      vatRegTin: record.company.tin ?? '',
      companyTinLine: record.company.tin ? `VAT REG TIN: ${record.company.tin}` : '',
      companyContactLine: [record.company.contactNumber, record.company.email].filter(Boolean).join(' | '),
      logoUrl: record.company.logoPublicUrl ?? '',
      logoImageUrl: record.company.logoPublicUrl ?? '',
      reportTitle: 'PETTY CASH VOUCHER',
      documentNo: record.transactionNo,
      documentDate: record.documentDate.toISOString().slice(0, 10),
      status: record.status,
      reference: record.projectNameSnapshot ?? record.projectCodeSnapshot ?? '',
      partyName: record.partyNameSnapshot,
      responsibilityCenter: record.responsibilityCenterSnapshot ?? '',
      projectCode: record.projectCodeSnapshot ?? '',
      projectName: record.projectNameSnapshot ?? '',
      particulars: items.find((item) => item.particulars)?.particulars ?? record.remarks ?? '',
      purpose: record.remarks ?? '',
      remarks: record.remarks ?? '',
      pettyCashFund: record.details.find((detail) => detail.accountTitleSnapshot)?.accountTitleSnapshot ?? '',
      currency: record.currencyCode,
      exchangeRate: Number(record.exchangeRate),
      preparedBy: '',
      verifiedBy: '',
      approvedBy: '',
      totalAmount: totalGrossAmount,
      totalGrossAmount,
      totalNetOfVatAmount,
      totalVatAmount,
      totalAtcAmount,
      grossAmount: totalGrossAmount,
      vatAmount: totalVatAmount,
      ewtAmount: totalAtcAmount,
      netOfVat: totalNetOfVatAmount,
      netAmount: cashReleased,
      cashReleased,
      items,
    };
  }

  private mapPettyCashReplenishmentData(
    record: Prisma.PettyCashReplenishmentGetPayload<{
      include: { details: { orderBy: { lineNumber: 'asc' } } };
    }> & { company: ReportCompany },
  ) {
    const items = record.details.map((detail) => ({
      date: detail.pettyCashDate?.toISOString().slice(0, 10) ?? '',
      pettyCashNo: detail.pettyCashNo ?? '',
      pcvDate: detail.pettyCashDate?.toISOString().slice(0, 10) ?? '',
      pcvNo: detail.pettyCashNo ?? '',
      supplierName: detail.supplierNameSnapshot ?? detail.custodianNameSnapshot ?? '',
      payee: detail.supplierNameSnapshot ?? detail.custodianNameSnapshot ?? '',
      disbursementType: detail.disbursementTypeSnapshot ?? '',
      particulars: detail.particulars ?? record.remarks ?? '',
      description: detail.disbursementTypeSnapshot ?? detail.particulars ?? '',
      grossAmount: Number(detail.grossAmount),
      amount: Number(detail.grossAmount),
      netAmount: Number(detail.netOfVatAmount),
      vatAmount: Number(detail.vatAmount),
      ewtAmount: Number(detail.atcAmount),
      costCenter: detail.responsibilityCenterSnapshot ?? '',
    }));
    const totalGrossAmount = items.reduce((sum, item) => sum + item.grossAmount, 0);
    const totalNetAmount = items.reduce((sum, item) => sum + item.netAmount, 0);
    const totalVatAmount = items.reduce((sum, item) => sum + item.vatAmount, 0);
    const totalEwtAmount = items.reduce((sum, item) => sum + item.ewtAmount, 0);
    const totalAmount = record.details.reduce((sum, detail) => sum + Number(detail.netPayableAmount), 0);

    return {
      companyName: record.company.name,
      companyAddress: record.company.address ?? '',
      telephoneNo: record.company.contactNumber ?? '',
      vatRegTin: record.company.tin ?? '',
      companyTinLine: record.company.tin ? `VAT REG TIN: ${record.company.tin}` : '',
      companyContactLine: [record.company.contactNumber, record.company.email].filter(Boolean).join(' | '),
      logoUrl: record.company.logoPublicUrl ?? '',
      logoImageUrl: record.company.logoPublicUrl ?? '',
      companySlogan: '',
      reportTitle: 'PETTY CASH REPLENISHMENT REPORT',
      documentNo: record.transactionNo,
      documentDate: record.documentDate.toISOString().slice(0, 10),
      status: record.status,
      partyName: record.partyNameSnapshot,
      custodianName: record.partyNameSnapshot,
      pettyCashFund: record.details.find((detail) => detail.accountTitleSnapshot)?.accountTitleSnapshot ?? '',
      remarks: record.remarks ?? '',
      purpose: record.remarks ?? '',
      currency: record.currencyCode,
      preparedBy: '',
      preparedSignature: '',
      preparedPosition: '',
      checkedBy: '',
      checkedSignature: '',
      checkedPosition: '',
      verifiedBy: '',
      approvedBy: '',
      approvedSignature: '',
      approvedPosition: '',
      notes: '',
      amountInWords: '',
      generatedAt: new Date().toISOString(),
      totalAmount,
      totalGrossAmount,
      totalNetAmount,
      totalVatAmount,
      totalEwtAmount,
      grossAmount: totalGrossAmount,
      netAmount: totalNetAmount,
      vatAmount: totalVatAmount,
      ewtAmount: totalEwtAmount,
      replenishmentAmount: totalAmount,
      items,
    };
  }

  private mapPcfRfCountSheetData(
    record: Prisma.PcfRfCountSheetGetPayload<{
      include: {
        denominations: true;
        checks: true;
        vouchers: true;
      };
    }> & { company: ReportCompany; preparedByName: string; approvedByName: string },
  ) {
    return {
      ...this.mapPreviewCompany(record.company),
      reportTitle: record.fundType === 'REVOLVING_FUND' ? 'REVOLVING FUND COUNT SHEET' : 'PETTY CASH COUNT SHEET',
      fundType: record.fundType,
      fundLabel: record.fundType === 'REVOLVING_FUND' ? 'Revolving Fund' : 'Petty Cash Fund',
      outstandingSectionLabel:
        record.fundType === 'REVOLVING_FUND'
          ? 'C. OUTSTANDING REVOLVING FUNDS (NOT YET REPLENISHED)'
          : 'C. OUTSTANDING PETTY CASH VOUCHERS (NOT YET REIMBURSED)',
      voucherNoLabel: record.fundType === 'REVOLVING_FUND' ? 'RF No.' : 'PCV No.',
      outstandingTotalLabel: record.fundType === 'REVOLVING_FUND' ? 'Total Outstanding RFs' : 'Total Outstanding PCVs',
      outstandingLessLabel: record.fundType === 'REVOLVING_FUND' ? 'Less: Outstanding RFs' : 'Less: Outstanding PCVs',
      actualFundLabel: record.fundType === 'REVOLVING_FUND' ? 'Actual Revolving Fund on Hand' : 'Actual Petty Cash on Hand',
      documentNo: record.sheetNo,
      documentDate: record.countDate.toISOString().slice(0, 10),
      countTime: record.countTime ?? '',
      fundTypeLabel: record.fundType === 'REVOLVING_FUND' ? 'Revolving Fund' : 'Petty Cash',
      custodianName: record.custodianNameSnapshot,
      custodianCode: record.custodianCodeSnapshot ?? '',
      responsibilityCenter: record.responsibilityCenterSnapshot ?? '',
      responsibilityCenterCode: record.responsibilityCenterCodeSnapshot ?? '',
      remarks: record.remarks ?? '',
      totalCashOnHand: Number(record.totalCashOnHand),
      totalUnreleasedChecks: Number(record.totalUnreleasedChecks),
      totalCashAndChecks: Number(record.totalCashAndChecks),
      totalOutstandingPcvs: Number(record.totalOutstandingPcvs),
      actualPettyCashOnHand: Number(record.actualPettyCashOnHand),
      authorizedFundAmount: Number(record.authorizedFundAmount),
      overShortAmount: Number(record.overShortAmount),
      preparedByName: record.preparedByName,
      witnessedByName: '',
      approvedByName: record.approvedByName,
      status: record.status,
      currency: record.company.baseCurrencyCode ?? 'PHP',
      items: record.denominations.map((d) => ({
        price: Number(d.denomination),
        qty: d.quantity,
        amount: Number(d.amount),
        denominationType: d.kind === 'COIN' ? 'Coin' : d.kind === 'BILL' ? 'Bill' : 'Cash',
      })),
      checks: record.checks.map((c) => ({
        checkDate: c.checkDate?.toISOString().slice(0, 10) ?? '',
        dvNo: c.dvNo ?? '',
        bankName: c.bankName ?? '',
        checkNo: c.checkNo,
        payee: c.payeeName ?? '',
        // Rows saved before the DV pull only have the combined Bank / Payee text.
        bankPayee: c.bankPayee || [c.bankName, c.payeeName].filter(Boolean).join(' / '),
        amount: Number(c.amount),
      })),
      vouchers: record.vouchers.map((v) => ({
        pcvDate: v.pcvDate?.toISOString().slice(0, 10) ?? '',
        pcvNo: v.pcvNo,
        payee: v.payee ?? v.payeeParticulars ?? '',
        particulars: v.particulars ?? v.payeeParticulars ?? '',
        amount: Number(v.amount),
      })),
    };
  }

  private mapRevolvingFundData(
    record: Prisma.RevolvingFundGetPayload<{
      include: { details: { orderBy: { lineNumber: 'asc' }; include: { vatTypeTax: true; atcTax: true } } };
    }> & { company: ReportCompany },
  ) {
    const items = record.details.map((detail) => ({
      lineNo: detail.lineNumber,
      date: detail.date?.toISOString().slice(0, 10) ?? '',
      supplierName: detail.partyNameSnapshot ?? '',
      payee: detail.partyNameSnapshot ?? record.partyNameSnapshot,
      particulars: detail.particulars ?? record.remarks ?? '',
      grossAmount: Number(detail.grossAmount),
      vatType: detail.vatTypeTax?.taxCode ?? '',
      vatAmount: Number(detail.vatAmount),
      ewtCode: detail.atcTax?.officialAtcCode ?? detail.atcTax?.taxCode ?? '',
      ewtAmount: Number(detail.atcAmount),
      netAmount: Number(detail.netOfVatAmount),
      cashReleased: Number(detail.netPayableAmount),
      costCenter: detail.responsibilityCenterSnapshot ?? '',
    }));
    return {
      ...this.mapPreviewCompany(record.company),
      reportTitle: 'REVOLVING FUND VOUCHER',
      documentNo: record.transactionNo,
      documentDate: record.documentDate.toISOString().slice(0, 10),
      status: record.status,
      partyName: record.partyNameSnapshot,
      responsibilityCenter: record.responsibilityCenterSnapshot ?? '',
      projectCode: record.projectCodeSnapshot ?? '',
      projectName: record.projectNameSnapshot ?? '',
      pettyCashFund: '',
      remarks: record.remarks ?? '',
      currency: record.currencyCode,
      exchangeRate: Number(record.exchangeRate),
      preparedBy: '',
      verifiedBy: '',
      approvedBy: '',
      totalAmount: items.reduce((sum, item) => sum + item.grossAmount, 0),
      totalGrossAmount: items.reduce((sum, item) => sum + item.grossAmount, 0),
      totalVatAmount: items.reduce((sum, item) => sum + item.vatAmount, 0),
      totalEwtAmount: items.reduce((sum, item) => sum + item.ewtAmount, 0),
      totalNetAmount: items.reduce((sum, item) => sum + item.netAmount, 0),
      items,
    };
  }

  private mapRevolvingFundReplenishmentData(
    record: Prisma.RevolvingFundReplenishmentGetPayload<{
      include: { details: { orderBy: { lineNumber: 'asc' } } };
    }> & { company: ReportCompany },
  ) {
    const items = record.details.map((detail) => ({
      date: detail.revolvingFundDate?.toISOString().slice(0, 10) ?? '',
      pettyCashNo: detail.revolvingFundNo ?? '',
      supplierName: detail.supplierNameSnapshot ?? detail.custodianNameSnapshot ?? '',
      disbursementType: detail.disbursementTypeSnapshot ?? '',
      particulars: detail.particulars ?? record.remarks ?? '',
      grossAmount: Number(detail.grossAmount),
      netAmount: Number(detail.netOfVatAmount),
      vatAmount: Number(detail.vatAmount),
      ewtAmount: Number(detail.atcAmount),
    }));
    return {
      ...this.mapPreviewCompany(record.company),
      reportTitle: 'REVOLVING FUND REPLENISHMENT REPORT',
      documentNo: record.transactionNo,
      documentDate: record.documentDate.toISOString().slice(0, 10),
      status: record.status,
      partyName: record.partyNameSnapshot,
      pettyCashFund: '',
      remarks: record.remarks ?? '',
      currency: record.currencyCode,
      preparedBy: '',
      verifiedBy: '',
      approvedBy: '',
      totalAmount: record.details.reduce((sum, detail) => sum + Number(detail.netPayableAmount), 0),
      totalGrossAmount: items.reduce((sum, item) => sum + item.grossAmount, 0),
      totalNetAmount: items.reduce((sum, item) => sum + item.netAmount, 0),
      totalVatAmount: items.reduce((sum, item) => sum + item.vatAmount, 0),
      totalEwtAmount: items.reduce((sum, item) => sum + item.ewtAmount, 0),
      items,
    };
  }

  private mapRequestForPaymentData(
    record: Prisma.RequestForPaymentGetPayload<{
      include: { details: { orderBy: { lineNumber: 'asc' } } };
    }> & { company: ReportCompany },
  ) {
    const items = record.details.map((detail) => ({
      lineNo: detail.lineNumber,
      date: detail.date?.toISOString().slice(0, 10) ?? '',
      sourceModule: detail.purchaseOrderEntryId ? 'PO' : detail.accountsPayableVoucherDetailId ? 'APV' : '',
      sourceTransactionNo: detail.sourceTransactionNoSnapshot ?? '',
      particulars: detail.particulars ?? '',
      costCenter: detail.responsibilityCenterSnapshot ?? '',
      supplierCode: detail.partyCodeSnapshot ?? '',
      supplierName: detail.partyNameSnapshot ?? '',
      disbursementType: detail.disbursementTypeSnapshot ?? '',
      accountCode: detail.accountCodeSnapshot ?? '',
      accountTitle: detail.accountTitleSnapshot ?? '',
      amount: Number(detail.amount),
      grossAmount: Number(detail.grossAmount),
      vatPercent: Number(detail.vatPercent),
      vatAmount: Number(detail.vatAmount),
      netOfVatAmount: Number(detail.netOfVatAmount),
      atcTreatment: detail.atcTreatment,
      atcPercent: Number(detail.atcRate),
      atcAmount: Number(detail.atcAmount),
      netPayableAmount: Number(detail.netPayableAmount),
      remarks: detail.remarks ?? '',
    }));
    return {
      ...this.mapPreviewCompany(record.company),
      reportTitle: 'REQUEST FOR PAYMENT',
      documentNo: record.transactionNo,
      documentDate: record.documentDate.toISOString().slice(0, 10),
      dateNeeded: toManilaDateTimeValue(record.dateNeeded),
      status: record.status,
      partyCode: record.partyCodeSnapshot,
      partyName: record.partyNameSnapshot,
      paymentType: record.paymentTypeNameSnapshot ?? '',
      projectName: record.projectNameSnapshot ?? '',
      remarks: record.remarks ?? '',
      currency: record.currencyCode,
      grossAmount: items.reduce((sum, item) => sum + item.grossAmount, 0),
      netOfVatAmount: items.reduce((sum, item) => sum + item.netOfVatAmount, 0),
      vatAmount: items.reduce((sum, item) => sum + item.vatAmount, 0),
      atcAmount: items.reduce((sum, item) => sum + item.atcAmount, 0),
      totalAmount: items.reduce((sum, item) => sum + item.netPayableAmount, 0),
      preparedBy: '',
      verifiedBy: '',
      approvedBy: '',
      items,
    };
  }

  private mapAdvancesToSuppliersData(record: Prisma.AdvancesToSupplierGetPayload<Record<string, never>> & { company: ReportCompany }) {
    return {
      ...this.mapPreviewCompany(record.company),
      reportTitle: 'ADVANCES TO SUPPLIERS',
      documentNo: record.transactionNo,
      documentDate: record.documentDate.toISOString().slice(0, 10),
      status: record.status,
      partyCode: record.partyCodeSnapshot,
      partyName: record.partyNameSnapshot,
      projectName: record.projectNameSnapshot ?? '',
      costCenter: record.responsibilityCenterSnapshot ?? '',
      poReference: record.poReference,
      totalPoAmount: Number(record.totalPoAmount),
      advancePaymentType: record.advancePaymentType,
      advancePaymentPercentage: Number(record.advancePaymentPercentage),
      accountTitle: record.accountTitleSnapshot ?? record.accountCodeSnapshot,
      remarks: record.remarks ?? '',
      currency: record.currencyCode,
      totalAmount: Number(record.amount),
      preparedBy: '',
      verifiedBy: '',
      approvedBy: '',
      items: [],
    };
  }

  private mapPreviewCompany(company: ReportCompany) {
    return {
      companyName: company.name,
      companyAddress: company.address ?? '',
      vatRegTin: company.tin ?? '',
      telephoneNo: company.contactNumber ?? '',
      logoUrl: company.logoPublicUrl ?? '',
    };
  }

  private mapAccountsPayableVoucherData(
    record: Prisma.AccountsPayableVoucherGetPayload<{
      include: { term: true; creditAccount: true; details: { orderBy: { lineNumber: 'asc' } } };
    }> & { company: ReportCompany; branchUnit?: { name: string } | null },
    journalHeaders: Array<{
      currencyCode: string;
      exchangeRate: Prisma.Decimal;
      details: Array<{
        accountCodeSnapshot: string;
        accountTitleSnapshot: string;
        debit: Prisma.Decimal;
        credit: Prisma.Decimal;
        particulars: string | null;
        partyCodeSnapshot: string | null;
        partyNameSnapshot: string | null;
        responsibilityCenterSnapshot: string | null;
        refNo: string | null;
      }>;
    }>,
  ) {
    const items = record.details.map((detail) => ({
      account: detail.expenseAccountCodeSnapshot,
      accountTitle: detail.expenseTypeSnapshot,
      payee: detail.partyNameSnapshot ?? record.partyNameSnapshot,
      particulars: detail.particulars ?? '',
      costCenter: detail.responsibilityCenterSnapshot ?? record.responsibilityCenterSnapshot ?? '',
      debit: Number(detail.totalAmountDue),
      credit: 0,
      itemCode: detail.expenseAccountCodeSnapshot,
      description: detail.particulars ?? detail.expenseTypeSnapshot,
      partyCode: detail.partyCodeSnapshot ?? record.partyCodeSnapshot,
      partyName: detail.partyNameSnapshot ?? record.partyNameSnapshot,
      amount: Number(detail.amount),
      netAmount: Number(detail.netAmount),
      vat: detail.vat ?? '',
      vatPercent: Number(detail.vatPercent),
      vatAmount: Number(detail.vatAmount),
      ewt: detail.atc ?? '',
      ewtPercent: Number(detail.atcPercent),
      ewtAmount: Number(detail.atcAmount),
      totalAmountDue: Number(detail.totalAmountDue),
      responsibilityCenter: detail.responsibilityCenterSnapshot ?? record.responsibilityCenterSnapshot ?? '',
      referenceNo: detail.referenceNo ?? '',
    }));
    const accountingEntries = journalHeaders.flatMap((header) =>
      header.details.map((entry) => ({
        account: entry.accountCodeSnapshot,
        accountCode: entry.accountCodeSnapshot,
        accountTitle: entry.accountTitleSnapshot,
        payee: entry.partyNameSnapshot ?? record.partyNameSnapshot,
        partyCode: entry.partyCodeSnapshot ?? record.partyCodeSnapshot,
        partyName: entry.partyNameSnapshot ?? record.partyNameSnapshot,
        particulars: entry.particulars ?? '',
        costCenter: entry.responsibilityCenterSnapshot ?? record.responsibilityCenterSnapshot ?? '',
        debit: Number(entry.debit),
        credit: Number(entry.credit),
        currency: header.currencyCode,
        exchangeRate: Number(header.exchangeRate),
        referenceNo: entry.refNo ?? '',
      })),
    );
    const totalAmount = items.reduce((sum, item) => sum + item.totalAmountDue, 0);
    const totalGrossAmount = items.reduce((sum, item) => sum + item.amount, 0);
    const totalNetAmount = items.reduce((sum, item) => sum + item.netAmount, 0);
    const totalVatAmount = items.reduce((sum, item) => sum + item.vatAmount, 0);
    const totalEwtAmount = items.reduce((sum, item) => sum + item.ewtAmount, 0);
    const totalDebit = accountingEntries.reduce((sum, entry) => sum + entry.debit, 0);
    const totalCredit = accountingEntries.reduce((sum, entry) => sum + entry.credit, 0);

    return {
      companyName: record.company.name,
      companyAddress: record.company.address ?? '',
      telephoneNo: record.company.contactNumber ?? '',
      vatRegTin: record.company.tin ?? '',
      logoUrl: record.company.logoPublicUrl ?? '',
      reportTitle: 'ACCOUNTS PAYABLE VOUCHER',
      documentNo: record.transactionNo,
      transactionNo: record.transactionNo,
      documentDate: record.documentDate.toISOString().slice(0, 10),
      dueDate: record.dueDate.toISOString().slice(0, 10),
      partyCode: record.partyCodeSnapshot,
      partyName: record.partyNameSnapshot,
      address: record.addressSnapshot ?? '',
      contactPerson: record.contactPersonSnapshot ?? '',
      contactNo: record.contactNoSnapshot ?? '',
      projectCode: record.projectCode ?? '',
      projectName: record.projectName ?? '',
      purchaseType: record.payableType,
      payableType: record.payableType,
      referenceNo: record.referenceNo ?? '',
      remarks: record.remarks ?? '',
      purpose: record.remarks ?? record.term?.name ?? '',
      terms: record.term?.name ?? '',
      termsOfPayment: record.term?.name ?? '',
      warehouse: record.branchUnit?.name ?? '',
      currency: record.currencyCode,
      exchangeRate: Number(record.exchangeRate),
      creditAccountCode: record.creditAccount.accountCode,
      creditAccountTitle: record.creditAccount.accountTitle,
      preparedBy: '',
      verifiedBy: '',
      approvedBy: '',
      totalAmount,
      totalGrossAmount,
      totalNetAmount,
      totalVatAmount,
      totalEwtAmount,
      totalDebit,
      totalCredit,
      totalPayable: totalAmount,
      items,
      accountingEntries,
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
    branchUnit?: { name: string } | null;
    company: ReportCompany;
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
      warehouse: record.branchUnit?.name ?? '',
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

  private mapPurchaseOrderData(record: {
    transNo: string;
    poDate: Date;
    dateNeeded: Date | null;
    partyCodeSnapshot: string;
    partyNameSnapshot: string;
    addressSnapshot: string | null;
    contactNoSnapshot: string | null;
    contactPersonSnapshot: string | null;
    projectCodeSnapshot: string | null;
    projectNameSnapshot: string | null;
    termNameSnapshot: string | null;
    purchaseType: Prisma.JsonValue;
    currencyCode: string;
    exchangeRate: Prisma.Decimal;
    remarks: string | null;
    branchUnit?: { name: string } | null;
    company: ReportCompany;
    purchaseRequest: { transNo: string } | null;
    entries: Array<{
      itemCode: string | null;
      barcode: string | null;
      description: string;
      uom: string | null;
      poQty: Prisma.Decimal;
      price: Prisma.Decimal;
      grossAmount: Prisma.Decimal;
      discountAmount: Prisma.Decimal;
      vatAmount: Prisma.Decimal;
      netOfVatAmount: Prisma.Decimal;
      prNoSnapshot: string | null;
      canvassNoSnapshot: string | null;
      responsibilityCenterName: string | null;
      responsibilityCenter: { name: string } | null;
    }>;
  }) {
    const items = record.entries.map((entry) => {
      const quantity = Number(entry.poQty);
      const unitCost = Number(entry.price);
      const grossAmount = Number(entry.grossAmount);
      const vatAmount = Number(entry.vatAmount);
      const amount = Number(entry.netOfVatAmount);
      const description = entry.description;
      const costCenter = entry.responsibilityCenter?.name ?? entry.responsibilityCenterName ?? '';

      return {
        account: entry.itemCode ?? '',
        payee: record.partyNameSnapshot,
        particulars: description,
        costCenter,
        debit: amount,
        credit: 0,
        itemCode: entry.itemCode ?? '',
        barcode: entry.barcode ?? '',
        description,
        qty: quantity,
        quantity,
        uom: entry.uom ?? '',
        unitCost,
        cost: unitCost,
        grossAmount,
        discountAmount: Number(entry.discountAmount),
        vatAmount,
        netOfVatAmount: amount,
        amount,
        prNo: entry.prNoSnapshot ?? record.purchaseRequest?.transNo ?? '',
        canvassNo: entry.canvassNoSnapshot ?? '',
      };
    });

    const totalAmount = items.reduce((total, item) => total + item.amount, 0);
    const totalGrossAmount = items.reduce((total, item) => total + item.grossAmount, 0);
    const totalVatAmount = items.reduce((total, item) => total + item.vatAmount, 0);

    return {
      companyName: record.company.name,
      companyAddress: record.company.address ?? '',
      telephoneNo: record.company.contactNumber ?? '',
      vatRegTin: record.company.tin ?? '',
      reportTitle: 'PURCHASE ORDER',
      documentNo: record.transNo,
      documentDate: record.poDate.toISOString().slice(0, 10),
      deliveryDate: record.dateNeeded?.toISOString().slice(0, 10) ?? '',
      partyCode: record.partyCodeSnapshot,
      partyName: record.partyNameSnapshot,
      address: record.addressSnapshot ?? '',
      contactNo: record.contactNoSnapshot ?? '',
      contactPerson: record.contactPersonSnapshot ?? '',
      purchaseType: formatPurchaseType(record.purchaseType),
      projectCode: record.projectCodeSnapshot ?? '',
      projectName: record.projectNameSnapshot ?? '',
      purpose: record.remarks ?? '',
      remarks: record.remarks ?? '',
      warehouse: record.branchUnit?.name ?? '',
      termsOfPayment: record.termNameSnapshot ?? '',
      prNo: record.purchaseRequest?.transNo ?? '',
      currency: record.currencyCode,
      exchangeRate: Number(record.exchangeRate),
      preparedBy: '',
      verifiedBy: '',
      approvedBy: '',
      totalAmount,
      totalGrossAmount,
      totalVatAmount,
      totalCredit: 0,
      items,
    };
  }
}

function formatPurchaseType(value: Prisma.JsonValue): string {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string').join(', ');
  }

  if (typeof value === 'string') {
    return value;
  }

  if (value === null) {
    return '';
  }

  return JSON.stringify(value) ?? '';
}
