import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { ensureActiveCompanyAccess, ensureActiveCompanyAdminAccess, getActiveCompanyId } from '../../../common/utils/module-access.util';
import { PrismaService } from '../../../prisma/prisma.service';
import type { PreviewCustomizedReportDto } from './dto/preview-customized-report.dto';
import type { SaveCustomizedReportLayoutDto } from './dto/save-customized-report-layout.dto';

const PurchaseRequestReportModuleCode = 'PR';
const PurchaseOrderReportModuleCode = 'PO';
const AccountsPayableVoucherReportModuleCode = 'APV';
const PettyCashReplenishmentReportModuleCode = 'PCR';
const PettyCashVoucherReportModuleCode = 'PCV';
const DisbursementVoucherReportModuleCode = 'DV';
const SupportedReportModuleCodes = new Set([
  PurchaseRequestReportModuleCode,
  PurchaseOrderReportModuleCode,
  AccountsPayableVoucherReportModuleCode,
  PettyCashReplenishmentReportModuleCode,
  PettyCashVoucherReportModuleCode,
  DisbursementVoucherReportModuleCode,
]);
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
      if (normalizedModuleCode === PettyCashReplenishmentReportModuleCode || normalizedModuleCode === PettyCashVoucherReportModuleCode) {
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
    if (normalizedModuleCode === DisbursementVoucherReportModuleCode) {
      return this.getDisbursementVoucherPreview(companyId, normalizedModuleCode, dto);
    }
    if (normalizedModuleCode === AccountsPayableVoucherReportModuleCode) {
      return this.getAccountsPayableVoucherPreview(companyId, normalizedModuleCode, dto);
    }
    if (normalizedModuleCode === PurchaseOrderReportModuleCode) {
      return this.getPurchaseOrderPreview(companyId, normalizedModuleCode, dto);
    }
    if (normalizedModuleCode === PettyCashReplenishmentReportModuleCode) {
      return this.getPettyCashReplenishmentPreview(companyId, normalizedModuleCode, dto);
    }
    if (normalizedModuleCode === PettyCashVoucherReportModuleCode) {
      return this.getPettyCashVoucherPreview(companyId, normalizedModuleCode, dto);
    }

    return this.getPurchaseRequestPreview(companyId, normalizedModuleCode, dto);
  }

  private async getDisbursementVoucherPreview(companyId: number, moduleCode: string, dto: PreviewCustomizedReportDto) {
    const voucherId = this.parseTransactionId(dto.disbursementVoucherId, 'disbursementVoucherId');
    const voucher = await this.prisma.disbursementVoucher.findFirst({
      where: { id: voucherId, companyId, deletedAt: null },
      include: { company: true, party: true, details: { orderBy: { lineNumber: 'asc' } } },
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
    return {
      moduleCode,
      layout: this.mapLayout(layout),
      data: {
        companyName: voucher.company.name,
        companyAddress: voucher.company.address ?? '',
        companyTin: voucher.company.tin ?? '',
        companyContactLine: [voucher.company.contactNumber, voucher.company.website].filter(Boolean).join('  |  '),
        companyWebsite: voucher.company.website ?? '',
        companyTagline: '',
        logoImageUrl: voucher.company.logoPublicUrl ?? '',
        reportTitle: 'DISBURSEMENT VOUCHER',
        documentSubtitle: voucher.disbursementType ?? '',
        documentNo: voucher.voucherNo,
        documentDate: voucher.voucherDate.toISOString().slice(0, 10),
        checkDmNo: paymentText('checkNo') || paymentText('paymentReferenceNo'),
        checkDmDate: paymentText('checkDate'),
        status: voucher.status,
        partyName,
        referenceModule: voucher.referenceModule ?? '',
        refNo: voucher.voucherReferenceNo ?? '',
        invoiceReferenceNo: voucher.invoiceReferenceNo ?? '',
        paymentType: voucher.paymentMethod,
        paymentFrom: [paymentText('bankName'), paymentText('bankBranch')].filter(Boolean).join(' - ') || paymentText('bankAccountName'),
        currencyDetails: `${voucher.currencyCode} / Rate ${voucher.exchangeRate.toString()}`,
        projectAndCostCenter: voucher.projectName ?? '',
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
          particulars: item.particulars ?? item.remarks ?? '',
          costCenter: [item.responsibilityCenterSnapshot, voucher.projectName].filter(Boolean).join(' / '),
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
        branchUnit: true,
        company: true,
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

    return {
      moduleCode,
      layout: this.mapLayout(layout),
      data: this.mapAccountsPayableVoucherData(voucher, journalHeaders),
    };
  }

  private async getPurchaseRequestPreview(companyId: number, moduleCode: string, dto: PreviewCustomizedReportDto) {
    const requestId = this.parseTransactionId(dto.purchaseRequestId, 'purchaseRequestId');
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
          moduleCode,
        },
      },
    });

    if (!layout) {
      throw new NotFoundException(`No customized report layout exists for module '${moduleCode}'.`);
    }

    return {
      moduleCode,
      layout: this.mapLayout(layout),
      data: this.mapPurchaseRequestData(purchaseRequest),
    };
  }

  private async getPurchaseOrderPreview(companyId: number, moduleCode: string, dto: PreviewCustomizedReportDto) {
    const orderId = this.parseTransactionId(dto.purchaseOrderId, 'purchaseOrderId');
    const purchaseOrder = await this.prisma.purchaseOrder.findFirst({
      where: { id: orderId, companyId, deletedAt: null },
      include: {
        branchUnit: true,
        company: true,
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

    return {
      moduleCode,
      layout: this.mapLayout(layout),
      data: this.mapPurchaseOrderData(purchaseOrder),
    };
  }

  private async getPettyCashReplenishmentPreview(companyId: number, moduleCode: string, dto: PreviewCustomizedReportDto) {
    const replenishmentId = this.parseTransactionId(dto.pettyCashReplenishmentId, 'pettyCashReplenishmentId');
    const record = await this.prisma.pettyCashReplenishment.findFirst({
      where: { id: replenishmentId, companyId, deletedAt: null },
      include: { company: true, details: { orderBy: { lineNumber: 'asc' } } },
    });
    if (!record) {
      throw new NotFoundException('Petty cash replenishment not found.');
    }
    const branchUnitId = record.branchUnitId ?? (await this.resolveBranchUnitId(companyId, dto.branchUnitId));
    if (dto.branchUnitId && dto.branchUnitId !== branchUnitId) {
      throw new BadRequestException('The selected branch does not match the petty cash replenishment.');
    }
    const layout = await this.prisma.customizedReportLayout.findUnique({
      where: { companyId_branchUnitId_moduleCode: { companyId, branchUnitId, moduleCode } },
    });
    if (!layout) {
      throw new NotFoundException(`No customized report layout exists for module '${moduleCode}'.`);
    }

    const items = record.details.map((detail) => ({
      pcvDate: detail.pettyCashDate?.toISOString().slice(0, 10) ?? '',
      pcvNo: detail.pettyCashNo ?? '',
      supplierName: detail.supplierNameSnapshot ?? detail.custodianNameSnapshot ?? '',
      disbursementType: detail.disbursementType ?? '',
      grossAmount: Number(detail.amount),
      netAmount: Number(detail.netAmount),
      vatAmount: Number(detail.vatAmount),
      ewtAmount: Number(detail.ewtAmount),
      particulars: detail.particulars ?? detail.remarks ?? record.remarks ?? '',
    }));
    const grossAmount = items.reduce((sum, item) => sum + item.grossAmount, 0);
    const netAmount = items.reduce((sum, item) => sum + item.netAmount, 0);
    const vatAmount = items.reduce((sum, item) => sum + item.vatAmount, 0);
    const ewtAmount = items.reduce((sum, item) => sum + item.ewtAmount, 0);
    return {
      moduleCode,
      layout: this.mapLayout(layout),
      data: {
        companyName: record.company.name,
        companyAddress: record.company.address ?? '',
        companyTinLine: record.company.tin ? `VAT REG TIN: ${record.company.tin}` : '',
        companyContactLine: [record.company.contactNumber, record.company.email].filter(Boolean).join(' | '),
        logoImageUrl: record.company.logoPublicUrl ?? '',
        reportTitle: 'PETTY CASH REPLENISHMENT REPORT',
        documentNo: record.transactionNo,
        documentDate: record.documentDate.toISOString().slice(0, 10),
        custodianName: record.partyNameSnapshot,
        pettyCashFund: record.accountTitleSnapshot ?? '',
        remarks: record.remarks ?? '',
        status: record.status,
        currency: record.currencyCode,
        grossAmount,
        netAmount,
        vatAmount,
        ewtAmount,
        replenishmentAmount: record.details.reduce((sum, detail) => sum + Number(detail.disburseAmount), 0),
        items,
      },
    };
  }

  private async getPettyCashVoucherPreview(companyId: number, moduleCode: string, dto: PreviewCustomizedReportDto) {
    const voucherId = this.parseTransactionId(dto.pettyCashVoucherId, 'pettyCashVoucherId');
    const record = await this.prisma.pettyCashVoucher.findFirst({
      where: { id: voucherId, companyId, deletedAt: null },
      include: { company: true, creditAccount: true, details: { orderBy: { lineNumber: 'asc' } } },
    });
    if (!record) throw new NotFoundException('Petty cash voucher not found.');
    const branchUnitId = record.branchUnitId ?? (await this.resolveBranchUnitId(companyId, dto.branchUnitId));
    if (dto.branchUnitId && dto.branchUnitId !== branchUnitId) {
      throw new BadRequestException('The selected branch does not match the petty cash voucher.');
    }
    const layout = await this.prisma.customizedReportLayout.findUnique({
      where: { companyId_branchUnitId_moduleCode: { companyId, branchUnitId, moduleCode } },
    });
    if (!layout) throw new NotFoundException(`No customized report layout exists for module '${moduleCode}'.`);

    const items = record.details.map((detail) => ({
      lineNo: detail.lineNumber,
      date: detail.date?.toISOString().slice(0, 10) ?? '',
      supplierName: detail.supplierNameSnapshot ?? '',
      particulars: detail.particulars ?? detail.remarks ?? record.remarks ?? '',
      grossAmount: Number(detail.grossAmount),
      vatType: detail.vatType ?? '',
      vatRate: Number(detail.vatPercent),
      vatAmount: Number(detail.vatAmount),
      ewtCode: detail.ewtCode ?? '',
      ewtRate: Number(detail.ewtPercent),
      ewtAmount: Number(detail.ewtAmount),
      netOfVat: Number(detail.netAmount),
    }));
    return {
      moduleCode,
      layout: this.mapLayout(layout),
      data: {
        companyName: record.company.name,
        companyAddress: record.company.address ?? '',
        companyTinLine: record.company.tin ? `VAT REG TIN: ${record.company.tin}` : '',
        companyContactLine: [record.company.contactNumber, record.company.email].filter(Boolean).join(' | '),
        logoImageUrl: record.company.logoPublicUrl ?? '',
        reportTitle: 'PETTY CASH VOUCHER',
        documentNo: record.transactionNo,
        documentDate: record.documentDate.toISOString().slice(0, 10),
        status: record.status,
        reference: record.projectName ?? record.projectCode ?? '',
        partyName: record.partyNameSnapshot,
        responsibilityCenter: record.responsibilityCenterSnapshot ?? '',
        projectName: record.projectName ?? '',
        particulars: items.find((item) => item.particulars)?.particulars ?? record.remarks ?? '',
        remarks: record.remarks ?? '',
        pettyCashFund: record.creditAccount?.accountTitle ?? record.accountCodeSnapshot,
        currency: record.currencyCode,
        exchangeRate: Number(record.exchangeRate),
        grossAmount: items.reduce((sum, item) => sum + item.grossAmount, 0),
        vatAmount: items.reduce((sum, item) => sum + item.vatAmount, 0),
        ewtAmount: items.reduce((sum, item) => sum + item.ewtAmount, 0),
        netOfVat: items.reduce((sum, item) => sum + item.netOfVat, 0),
        netAmount: record.details.reduce((sum, detail) => sum + Number(detail.disburseAmount), 0),
        items,
      },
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
    if (!SupportedReportModuleCodes.has(normalized)) {
      throw new BadRequestException(`Customized report module '${normalized}' is not implemented yet. Supported modules: PR, PO, APV, PCR, DV, PCV.`);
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

  private mapAccountsPayableVoucherData(
    record: Prisma.AccountsPayableVoucherGetPayload<{
      include: { branchUnit: true; company: true; term: true; creditAccount: true; details: { orderBy: { lineNumber: 'asc' } } };
    }>,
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
      ewt: detail.ewt ?? '',
      ewtPercent: Number(detail.ewtPercent),
      ewtAmount: Number(detail.ewtAmount),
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
      warehouse: record.branchUnit.name,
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
    branchUnit: { name: string };
    company: { name: string; address: string | null; contactNumber: string | null; tin: string | null; logoPublicUrl: string | null };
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
      netAmount: Prisma.Decimal;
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
      const amount = Number(entry.netAmount);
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
        netAmount: amount,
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
      warehouse: record.branchUnit.name,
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
