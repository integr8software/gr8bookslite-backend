import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, TransactionNumberInputMode } from '#gr8neo/prisma/books';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import {
  formatTransactionNumber,
  generateTemporaryTransactionNumberForCompanyBranch,
  resolveTransactionNumberForCompanyBranch,
  resolveTransactionNumberSequenceForCompanyBranch,
} from '../../../books/system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import { SaveSalesInvoiceDto } from './dto/save-sales-invoice.dto';
import { assertSalesInvoiceReceiptBalance } from './sales-invoice-receipt-balance';
import { assertSalesInvoiceEntriesBalanced, setSalesInvoiceJournalStatus, syncSalesInvoiceJournal } from './sales-invoice-journal';
import { assertFirstReceiptForInvoice } from '../sales-flow-fifo';
import { assertDateWithinNumberNeighbors, assertNotBackdated } from '../sales-document-number-order';
import { SalesInvoiceSettingsService } from './settings/sales-invoice-settings.service';
import { calculateTermDueDate } from '../../maintenance/terms-maintenance/terms-due-date.util';
import { receivableAmount, salesInvoiceReceivableEntry } from '../../cash-receipt/collection-receipt/collection-receipt-invoice-balance';
import { findSalesInvoiceOtherReceiptCollections } from '../../cash-receipt/sales-invoice-other-receipts';
import { findSalesInvoicePostedCollections } from '../../cash-receipt/sales-invoice-receipt-guard';

const SalesInvoiceStatuses = new Set(['Active', 'Posted', 'Cancelled', 'Closed', 'Disapproved', 'Draft', 'Pending']);

@Injectable()
export class SalesInvoiceService {
  private get prisma() {
    return this.prismaProvider.persistence;
  }

  constructor(
    private readonly prismaProvider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly moduleSettings: SalesInvoiceSettingsService,
  ) {}

  async findAll(user: AuthUser) {
    const companyId = await this.getCompanyId(user);
    const rows = await this.prisma.salesInvoice.findMany({
      where: { companyId, deletedAt: null },
      orderBy: [{ invoiceDate: 'desc' }, { id: 'desc' }],
    });
    return { invoices: rows.map((row) => this.map(row)) };
  }

  async findOne(user: AuthUser, id: string) {
    const companyId = await this.getCompanyId(user);
    return { invoice: this.map(await this.findRecord(companyId, parsePositiveBigIntId(id))) };
  }

  /** Unpaid balance an Official, Acknowledgement or Provisional Receipt can still collect, shared with Collection Receipts. */
  async getReceiptBalance(user: AuthUser, id: string) {
    const companyId = await this.getCompanyId(user);
    const invoice = await this.findRecord(companyId, parsePositiveBigIntId(id));
    const [collectionReceipts, otherReceipts] = await Promise.all([
      findSalesInvoicePostedCollections(this.prisma, companyId, invoice.branchUnitId, [invoice.transactionNo]),
      findSalesInvoiceOtherReceiptCollections(this.prisma, companyId, invoice.branchUnitId, [invoice.transactionNo]),
    ]);
    const values =
      invoice.formValues && typeof invoice.formValues === 'object' && !Array.isArray(invoice.formValues) ? (invoice.formValues as Record<string, unknown>) : {};
    const text = (key: string) => (typeof values[key] === 'string' ? values[key].trim() : '');
    const receivable = salesInvoiceReceivableEntry(invoice.formValues);
    const totalAmount = Number(receivableAmount(invoice));
    const collectedAmount = Math.round(((collectionReceipts.get(invoice.transactionNo) ?? 0) + (otherReceipts.get(invoice.transactionNo) ?? 0)) * 100) / 100;
    return {
      id: invoice.id.toString(),
      transactionNo: invoice.transactionNo,
      status: invoice.status,
      branchUnitId: invoice.branchUnitId,
      invoiceDate: invoice.invoiceDate.toISOString().slice(0, 10),
      partyCode: text('vceCode') || text('billToCode'),
      partyName: invoice.customerName,
      currency: invoice.currencyCode || text('currency') || 'PHP',
      exchangeRate: Number(invoice.exchangeRate) || 1,
      remarks: text('remarks'),
      accountCode: typeof receivable?.accountCode === 'string' ? receivable.accountCode.trim() : '',
      accountTitle: typeof receivable?.accountTitle === 'string' ? receivable.accountTitle.trim() : '',
      totalAmount,
      collectedAmount,
      remainingAmount: Math.max(0, Math.round((totalAmount - collectedAmount) * 100) / 100),
    };
  }

  async create(user: AuthUser, dto: SaveSalesInvoiceDto) {
    const companyId = await this.getCompanyId(user);
    const branchUnitId = await this.resolveBranch(companyId, dto.branchUnitId);
    this.validateStatus(dto.status);
    // Drafts may be unbalanced; anything submitted or posted needs balanced entries with account codes.
    if (this.requiresBalancedEntries(dto.status)) assertSalesInvoiceEntriesBalanced(dto.formValues);
    let issuedNumber: { from: string; to: string } | null = null;
    const record = await this.prisma
      .$transaction(
        async (tx) => {
          const deliveryReceipts = await this.validateReferencedDeliveryReceipts(tx, companyId, branchUnitId, dto.formValues);
          await this.assertTermsAllowed(tx, companyId, branchUnitId, dto.formValues, deliveryReceipts);
          await this.assertVatAllowed(tx, companyId, branchUnitId, dto.formValues);
          await this.assertDiscountsAllowed(tx, companyId, branchUnitId, dto.formValues);
          const headerReferences = await this.resolveHeaderReferences(tx, companyId, dto);
          const initialNumber = await this.resolveInitialNumber(tx, companyId, branchUnitId, dto.formValues);
          const officialNumber = dto.status === 'Posted' ? await this.issueOfficialNumber(tx, companyId, branchUnitId, initialNumber) : null;
          // SI number order = date order: no official number for a date before the last numbered SI.
          if (officialNumber) await assertNotBackdated(tx, { kind: 'SI', companyId, branchUnitId, documentDate: new Date(dto.invoiceDate) });
          const temporaryNumber = officialNumber ?? initialNumber;
          if (officialNumber) issuedNumber = { from: initialNumber, to: officialNumber };
          const formValues = {
            ...dto.formValues,
            invoiceNo: temporaryNumber,
            transNo: temporaryNumber,
          } as Prisma.InputJsonValue;
          const created = await tx.salesInvoice.create({
            data: {
              branchUnitId,
              companyId,
              createdByUserId: user.id,
              customerName: dto.customerName.trim(),
              ...headerReferences,
              formValues,
              grossAmount: new Prisma.Decimal(dto.grossAmount),
              invoiceDate: new Date(dto.invoiceDate),
              status: dto.status,
              ...(dto.status === 'Posted' ? { approvedAt: new Date() } : {}),
              transactionNo: temporaryNumber,
              attachments: (dto.attachments ?? []) as Prisma.InputJsonValue,
            },
          });
          if (deliveryReceipts.length > 0) {
            await tx.salesInvoiceDeliveryReceipt.createMany({
              data: deliveryReceipts.map((receipt) => ({ deliveryReceiptId: receipt.id, salesInvoiceId: created.id })),
              skipDuplicates: true,
            });
          }
          if (dto.status === 'Posted') {
            await assertSalesInvoiceReceiptBalance(tx, companyId, created.id);
            await assertFirstReceiptForInvoice(tx, companyId, created.id);
          } else if (deliveryReceipts.length > 0) {
            // Every save is limited to the Unserved DR Qty, not only posting.
            await assertSalesInvoiceReceiptBalance(tx, companyId, created.id, undefined, { allowZeroQuantity: true });
          }
          await syncSalesInvoiceJournal(tx, {
            companyId,
            branchUnitId,
            invoiceId: created.id,
            referenceNo: created.transactionNo,
            status: created.status,
            invoiceDate: created.invoiceDate,
            currencyCode: created.currencyCode,
            exchangeRate: created.exchangeRate,
            formValues: created.formValues,
          });
          return created;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      )
      .catch((error: unknown) => this.rethrowDuplicateNumber(error, this.getText(dto.formValues, 'transNo')));
    await this.writeAudit(user, companyId, record.id, record.transactionNo, 'CREATE', `${record.transactionNo} was created.`, record.status);
    if (issuedNumber) await this.writeIssuedAudit(user, companyId, record, issuedNumber);
    return { invoice: this.map(record), message: 'Sales invoice created.' };
  }

  async update(user: AuthUser, id: string, dto: SaveSalesInvoiceDto) {
    const companyId = await this.getCompanyId(user);
    const recordId = parsePositiveBigIntId(id);
    const existing = await this.findRecord(companyId, recordId);
    const branchUnitId = await this.resolveBranch(companyId, dto.branchUnitId);
    this.validateStatus(dto.status);
    // Editing an approved invoice sends it back to approval (Pending = For Approval). It keeps its SI No,
    // and its journal stays unposted until it is approved again.
    const wasApproved = existing.status === 'Approved' || existing.status === 'Posted' || existing.status === 'Closed';
    const status = wasApproved ? 'Pending' : dto.status;
    if (this.requiresBalancedEntries(status)) assertSalesInvoiceEntriesBalanced(dto.formValues);
    let issuedNumber: { from: string; to: string } | null = null;
    const record = await this.prisma.$transaction(
      async (tx) => {
        const deliveryReceipts = await this.validateReferencedDeliveryReceipts(tx, companyId, branchUnitId, dto.formValues);
        await this.assertTermsAllowed(tx, companyId, branchUnitId, dto.formValues, deliveryReceipts, this.savedTerms(existing));
        await this.assertVatAllowed(tx, companyId, branchUnitId, dto.formValues);
        await this.assertDiscountsAllowed(tx, companyId, branchUnitId, dto.formValues, existing.formValues);
        const headerReferences = await this.resolveHeaderReferences(tx, companyId, dto);
        // A MANUAL-numbered draft may change its SI No; numbers never change after approval.
        const typedNumber = this.getText(dto.formValues, 'transNo');
        let transactionNo = existing.transactionNo;
        if (
          !wasApproved &&
          typedNumber &&
          typedNumber !== existing.transactionNo &&
          !this.isTemporaryNumber(existing.transactionNo) &&
          !this.isTemporaryNumber(typedNumber)
        ) {
          await this.assertTransactionNumberAvailable(tx, companyId, branchUnitId, typedNumber, recordId);
          transactionNo = typedNumber;
        }
        if (status === 'Posted' || status === 'Approved') {
          const officialNumber = await this.issueOfficialNumber(tx, companyId, branchUnitId, transactionNo, recordId);
          if (officialNumber) {
            // SI number order = date order: no official number for a date before the last numbered SI.
            await assertNotBackdated(tx, { kind: 'SI', companyId, branchUnitId, recordId, documentDate: new Date(dto.invoiceDate) });
            issuedNumber = { from: transactionNo, to: officialNumber };
            transactionNo = officialNumber;
          }
        }
        // An issued SI keeps its number when edited; a changed date must stay between its neighbor numbers.
        const hasIssuedNumber = !this.isTemporaryNumber(existing.transactionNo) && !['Draft', 'Active'].includes(existing.status);
        if (hasIssuedNumber && existing.invoiceDate.toISOString().slice(0, 10) !== new Date(dto.invoiceDate).toISOString().slice(0, 10)) {
          await assertDateWithinNumberNeighbors(tx, {
            kind: 'SI',
            companyId,
            branchUnitId,
            recordId,
            transactionNo: existing.transactionNo,
            documentDate: new Date(dto.invoiceDate),
          });
        }
        const saved = await tx.salesInvoice.update({
          where: { id: recordId },
          data: {
            branchUnitId,
            customerName: dto.customerName.trim(),
            ...headerReferences,
            formValues: { ...dto.formValues, invoiceNo: transactionNo, transNo: transactionNo, status },
            grossAmount: new Prisma.Decimal(dto.grossAmount),
            invoiceDate: new Date(dto.invoiceDate),
            status,
            ...(status === 'Posted' && existing.status !== 'Posted' ? { approvedAt: new Date() } : {}),
            ...(wasApproved ? { approvedAt: null } : {}),
            transactionNo,
            attachments: (dto.attachments ?? existing.attachments) as Prisma.InputJsonValue,
            updatedByUserId: user.id,
          },
        });
        await tx.salesInvoiceDeliveryReceipt.deleteMany({ where: { salesInvoiceId: saved.id } });
        if (deliveryReceipts.length > 0) {
          await tx.salesInvoiceDeliveryReceipt.createMany({
            data: deliveryReceipts.map((receipt) => ({ deliveryReceiptId: receipt.id, salesInvoiceId: saved.id })),
            skipDuplicates: true,
          });
        }
        if (status === 'Approved' || status === 'Posted') {
          await assertSalesInvoiceReceiptBalance(tx, companyId, saved.id);
          await assertFirstReceiptForInvoice(tx, companyId, saved.id);
        } else if (deliveryReceipts.length > 0) {
          // Every save is limited to the Unserved DR Qty, not only posting.
          await assertSalesInvoiceReceiptBalance(tx, companyId, saved.id, undefined, { allowZeroQuantity: true });
        }
        await syncSalesInvoiceJournal(tx, {
          companyId,
          branchUnitId,
          invoiceId: saved.id,
          referenceNo: saved.transactionNo,
          status: saved.status,
          invoiceDate: saved.invoiceDate,
          currencyCode: saved.currencyCode,
          exchangeRate: saved.exchangeRate,
          formValues: saved.formValues,
        });
        return saved;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    await this.writeAudit(user, companyId, record.id, record.transactionNo, 'UPDATE', `${record.transactionNo} was updated.`, record.status);
    if (issuedNumber) await this.writeIssuedAudit(user, companyId, record, issuedNumber);
    return { invoice: this.map(record), message: 'Sales invoice updated.' };
  }

  async updateStatus(user: AuthUser, id: string, status: string) {
    const companyId = await this.getCompanyId(user);
    const recordId = parsePositiveBigIntId(id);
    const existing = await this.findRecord(companyId, recordId);
    this.validateStatus(status);
    if (status === 'Cancelled' && existing.status !== 'Cancelled' && !this.isTemporaryNumber(existing.transactionNo)) {
      throw new BadRequestException('Void the Sales Invoice with a reason instead.');
    }
    if (status === 'Posted') assertSalesInvoiceEntriesBalanced(existing.formValues);
    let issuedNumber: { from: string; to: string } | null = null;
    const saved = await this.prisma.$transaction(
      async (tx) => {
        if (status === 'Active' || status === 'Posted') {
          await this.validateReferencedDeliveryReceipts(tx, companyId, existing.branchUnitId, existing.formValues as Record<string, unknown>);
        }
        if (status === 'Posted') {
          await assertSalesInvoiceReceiptBalance(tx, companyId, recordId);
          await assertFirstReceiptForInvoice(tx, companyId, recordId);
        } else if (existing.status === 'Cancelled' && status !== 'Cancelled' && status !== 'Disapproved') {
          // Restoring a cancelled (reversed) invoice: its DR qty may have been invoiced by another SI meanwhile.
          await this.validateReferencedDeliveryReceipts(tx, companyId, existing.branchUnitId, existing.formValues as Record<string, unknown>);
          await assertSalesInvoiceReceiptBalance(tx, companyId, recordId, undefined, { allowZeroQuantity: true });
        }
        const officialNumber =
          status === 'Posted' ? await this.issueOfficialNumber(tx, companyId, existing.branchUnitId, existing.transactionNo, recordId) : null;
        if (officialNumber) {
          // SI number order = date order: no official number for a date before the last numbered SI.
          await assertNotBackdated(tx, { kind: 'SI', companyId, branchUnitId: existing.branchUnitId, recordId, documentDate: existing.invoiceDate });
          issuedNumber = { from: existing.transactionNo, to: officialNumber };
        }
        const transactionNo = officialNumber ?? existing.transactionNo;
        const reactivated = existing.status === 'Cancelled' && status !== 'Cancelled';
        const updated = await tx.salesInvoice.update({
          where: { id: recordId },
          data: {
            formValues: {
              ...(existing.formValues as Record<string, unknown>),
              status,
              invoiceNo: transactionNo,
              transNo: transactionNo,
              // The void record stays as history when a voided invoice is reactivated.
              ...(reactivated ? { reactivatedAt: new Date().toISOString() } : {}),
            },
            transactionNo,
            status,
            ...(status === 'Posted' && existing.status !== 'Posted' ? { approvedAt: new Date() } : {}),
            updatedByUserId: user.id,
          },
        });
        await setSalesInvoiceJournalStatus(tx, companyId, recordId, status, officialNumber ?? undefined);
        return updated;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    await this.writeAudit(
      user,
      companyId,
      saved.id,
      saved.transactionNo,
      existing.status === 'Cancelled' && status !== 'Cancelled' ? 'REACTIVATE' : 'STATUS_CHANGE',
      `${saved.transactionNo} status changed from ${existing.status} to ${status}.`,
      status,
    );
    if (issuedNumber) await this.writeIssuedAudit(user, companyId, saved, issuedNumber);
    return { invoice: this.map(saved), message: 'Sales invoice status updated.' };
  }

  async getApprovalHistory(user: AuthUser, id: string) {
    const companyId = await this.getCompanyId(user);
    const record = await this.findRecord(companyId, parsePositiveBigIntId(id));
    const approval = await this.prisma.approvalTransaction.findFirst({
      where: {
        companyId,
        moduleScope: { in: ['SI', 'SALE'] },
        OR: [{ referenceNo: `SALE-${record.id.toString()}` }, { referenceNo: record.transactionNo }],
      },
      include: { approvers: { orderBy: { sequence: 'asc' } } },
      orderBy: { createdAt: 'desc' },
    });
    const approverUserIds = approval?.approvers.map((item) => item.userId).filter((uid): uid is number => typeof uid === 'number') ?? [];
    const userMap = await this.core.auditUserNames(approverUserIds);
    return {
      history: {
        createdAt: record.createdAt.toISOString(),
        submittedAt: approval?.createdAt.toISOString() ?? null,
        status: record.status,
        postedAt: record.status === 'Posted' ? record.updatedAt.toISOString() : null,
        disapprovedAt: record.status === 'Disapproved' ? record.updatedAt.toISOString() : null,
        approvers:
          approval?.approvers.map((item) => ({
            name: (item.userId ? userMap.get(item.userId) : null) ?? 'Unknown user',
            sequence: item.sequence,
            status: item.status,
            approvedAt: item.approvedAt?.toISOString() ?? null,
            remarks: item.remarks,
          })) ?? [],
      },
    };
  }

  async getAuditTrail(user: AuthUser, id: string) {
    const companyId = await this.getCompanyId(user);
    const record = await this.findRecord(companyId, parsePositiveBigIntId(id));
    const events = await this.core.findManyAuditLogs({
      where: { companyId, entityType: 'SalesInvoice', entityId: record.id.toString() },
      orderBy: { createdAt: 'desc' },
    });
    const actorUserIds = events.map((e) => e.actorUserId).filter((uid): uid is number => typeof uid === 'number');
    const userMap = await this.core.auditUserNames(actorUserIds);
    return {
      events: events.map((event) => ({
        action: event.action,
        description: this.getDescription(event.metadata) ?? event.action,
        actorName: (event.actorUserId ? userMap.get(event.actorUserId) : null) ?? 'System',
        timestamp: event.createdAt.toISOString(),
      })),
    };
  }

  private async getCompanyId(user: AuthUser) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    return companyId;
  }

  private async resolveBranch(companyId: number, branchUnitId: number) {
    const branch = await this.core.findFirstCompanyUnit({ where: { id: branchUnitId, companyId, isActive: true }, select: { id: true } });
    if (!branch) throw new BadRequestException('Select a valid active branch.');
    return branch.id;
  }

  private async findRecord(companyId: number, id: bigint) {
    const record = await this.prisma.salesInvoice.findFirst({ where: { id, companyId, deletedAt: null } });
    if (!record) throw new NotFoundException('Sales invoice not found.');
    return record;
  }

  private validateStatus(status: string) {
    if (!SalesInvoiceStatuses.has(status)) throw new BadRequestException('Select a valid sales invoice status.');
  }

  private async validateReferencedDeliveryReceipts(tx: Prisma.TransactionClient, companyId: number, branchUnitId: number, formValues: Record<string, unknown>) {
    const deliveryReceiptNumbers =
      typeof formValues.drNo === 'string'
        ? Array.from(
            new Set(
              formValues.drNo
                .split(/[,;\r\n]+/)
                .map((value) => value.trim())
                .filter(Boolean),
            ),
          )
        : [];
    if (deliveryReceiptNumbers.length === 0) return [];

    const receipts = await tx.deliveryReceipt.findMany({
      where: {
        branchUnitId,
        companyId,
        deletedAt: null,
        transactionNo: { in: deliveryReceiptNumbers },
      },
      select: { id: true, status: true, transactionNo: true, termsSnapshot: true },
    });
    const postedNumbers = new Set(receipts.filter((receipt) => receipt.status === 'Posted').map((receipt) => receipt.transactionNo));
    const unapprovedNumbers = deliveryReceiptNumbers.filter((transactionNo) => !postedNumbers.has(transactionNo));
    if (unapprovedNumbers.length > 0) {
      throw new BadRequestException(
        `Approve the Delivery Receipt${unapprovedNumbers.length > 1 ? 's' : ''} before proceeding to Sales Invoice: ${unapprovedNumbers.join(', ')}.`,
      );
    }
    // Keep the order typed in the DR No. field so the first Delivery Receipt drives the default terms.
    return deliveryReceiptNumbers.flatMap((transactionNo) => receipts.filter((receipt) => receipt.transactionNo === transactionNo));
  }

  /**
   * Payment terms default from the first linked Delivery Receipt, else the customer master.
   * A different term is accepted only when the Sales Invoice module setting allows overrides.
   * Blank terms and terms already saved on the invoice stay accepted so older records can still be saved.
   */
  private async assertTermsAllowed(
    tx: Prisma.TransactionClient,
    companyId: number,
    branchUnitId: number,
    formValues: Record<string, unknown>,
    deliveryReceipts: { termsSnapshot: string | null }[],
    savedTerms?: string,
  ) {
    const submittedTerms = this.getText(formValues, 'terms');
    if (!submittedTerms || submittedTerms === savedTerms) return;
    const settings = await this.moduleSettings.getSalesInvoiceSettings(companyId, branchUnitId, tx);
    if (settings.allowTermsOverride) return;
    const defaultTerms = await this.resolveDefaultTerms(tx, companyId, formValues, deliveryReceipts);
    if (submittedTerms === defaultTerms) return;
    throw new BadRequestException(
      `Payment terms must follow the ${deliveryReceipts.length > 0 ? 'linked Delivery Receipt' : 'customer'} (${defaultTerms || 'none'}). Enable "Allow payment terms override" in Module Settings to change them.`,
    );
  }

  /**
   * Line discount controls (SI module settings): the discount may not exceed maxLineDiscountPercent of the line gross,
   * and when manual discounts are off it must come from an active Sales discount in Discount Maintenance.
   * Lines copied from a Delivery Receipt carry the Sales Order discount and skip the manual rule.
   * A line whose discount matches the saved invoice line is accepted so older invoices can still be saved.
   */
  private async assertDiscountsAllowed(
    tx: Prisma.TransactionClient,
    companyId: number,
    branchUnitId: number,
    formValues: Record<string, unknown>,
    savedValues?: Prisma.JsonValue,
  ) {
    const lines = this.lineRecords(formValues);
    const discounted = lines.filter((line) => Number(line.discount) > 0);
    if (discounted.length === 0) return;
    const settings = await this.moduleSettings.getSalesInvoiceSettings(companyId, branchUnitId, tx);
    const savedLines = new Map(this.lineRecords(savedValues).map((line) => [this.getText(line, 'id'), line]));
    const unchanged = (line: Record<string, unknown>) => {
      const saved = savedLines.get(this.getText(line, 'id'));
      return (
        Boolean(saved) &&
        Number(saved?.discount) === Number(line.discount) &&
        (saved ? this.getText(saved, 'discountMaintenanceId') : '') === this.getText(line, 'discountMaintenanceId')
      );
    };
    const label = (line: Record<string, unknown>) => this.getText(line, 'name') || this.getText(line, 'itemCode') || 'an item';
    const maxPercent = Number(settings.maxLineDiscountPercent) || 0;
    if (maxPercent > 0) {
      const over = discounted.find((line) => {
        const gross = Number(line.price) * Number(line.quantity);
        return !unchanged(line) && gross > 0 && (Number(line.discount) / gross) * 100 > maxPercent + 0.01;
      });
      if (over) throw new BadRequestException(`Discount on ${label(over)} exceeds the maximum line discount of ${maxPercent}%.`);
    }
    if (settings.allowManualDiscounts === false) {
      const candidates = discounted.filter((line) => !line.sourceDeliveryReceiptLineId && !unchanged(line));
      if (candidates.length === 0) return;
      const ids = candidates.map((line) => this.getText(line, 'discountMaintenanceId')).filter((id) => /^\d+$/.test(id));
      const discounts = ids.length
        ? await tx.discount.findMany({
            where: { companyId, id: { in: ids.map((id) => BigInt(id)) }, type: 'SALES', status: 'ACTIVE', deletedAt: null },
            select: { id: true, valueType: true, value: true },
          })
        : [];
      const byId = new Map(discounts.map((discount) => [discount.id.toString(), discount]));
      const manual = candidates.find((line) => {
        const discount = byId.get(this.getText(line, 'discountMaintenanceId'));
        if (!discount) return true;
        const gross = Number(line.price) * Number(line.quantity);
        const expected = discount.valueType === 'PERCENTAGE' ? Math.round(gross * Number(discount.value)) / 100 : Number(discount.value);
        return Math.abs(Math.min(expected, gross) - Number(line.discount)) > 0.01;
      });
      if (manual) throw new BadRequestException(`${label(manual)} has a manual discount; choose a discount from Discount Maintenance.`);
    }
  }

  private lineRecords(values: unknown): Record<string, unknown>[] {
    const record = values && typeof values === 'object' && !Array.isArray(values) ? (values as Record<string, unknown>) : {};
    const lines = Array.isArray(record.lineItems) ? record.lineItems : [];
    return lines.filter((line): line is Record<string, unknown> => Boolean(line) && typeof line === 'object' && !Array.isArray(line));
  }

  /** A company set as Non-VAT in the Sales Invoice module settings cannot charge output VAT. */
  private async assertVatAllowed(tx: Prisma.TransactionClient, companyId: number, branchUnitId: number, formValues: Record<string, unknown>) {
    const lines = Array.isArray(formValues.lineItems) ? (formValues.lineItems as unknown[]) : [];
    const hasVat = lines.some((raw) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
      const line = raw as Record<string, unknown>;
      return Number(line.vatAmount) > 0 || line.vatType === 'VATable' || String(line.vatable).toLowerCase() === 'true';
    });
    if (!hasVat) return;
    const settings = await this.moduleSettings.getSalesInvoiceSettings(companyId, branchUnitId, tx);
    if (settings.vatRegistered === false) {
      throw new BadRequestException('This company is set as Non-VAT in Module Settings; remove VAT from the invoice lines.');
    }
  }

  private async resolveDefaultTerms(
    tx: Prisma.TransactionClient,
    companyId: number,
    formValues: Record<string, unknown>,
    deliveryReceipts: { termsSnapshot: string | null }[],
  ) {
    const receiptTerms = deliveryReceipts[0]?.termsSnapshot?.trim();
    if (receiptTerms) return receiptTerms;
    const partyCode = this.getText(formValues, 'vceCode') || this.getText(formValues, 'billToCode');
    if (!partyCode) return '';
    const party = await tx.party.findFirst({
      where: { companyId, partyCodeNo: partyCode, deletedAt: null },
      select: { term: { select: { name: true } } },
    });
    return party?.term?.name?.trim() ?? '';
  }

  private savedTerms(record: { termsSnapshot: string | null; formValues: Prisma.JsonValue }) {
    if (record.termsSnapshot) return record.termsSnapshot;
    const values = record.formValues && typeof record.formValues === 'object' && !Array.isArray(record.formValues) ? record.formValues : {};
    return this.getText(values, 'terms');
  }

  private async resolveHeaderReferences(tx: Prisma.TransactionClient, companyId: number, dto: SaveSalesInvoiceDto) {
    const formValues = dto.formValues;
    const partyCode = this.getText(formValues, 'vceCode') || this.getText(formValues, 'billToCode');
    const address = this.getText(formValues, 'address');
    const party = partyCode ? await tx.party.findFirst({ where: { companyId, partyCodeNo: partyCode, deletedAt: null }, select: { id: true } }) : null;

    let partyAddressId: bigint | null = null;
    if (party && address) {
      const addresses = await tx.partyAddress.findMany({
        where: { partyId: party.id },
        select: {
          id: true,
          addressLine1: true,
          addressLine2: true,
          barangay: true,
          cityMunicipality: true,
          province: true,
          region: true,
          isBilling: true,
          isDefault: true,
        },
      });
      const normalizedAddress = this.normalizeAddress(address);
      const match = addresses
        .filter(
          (item) =>
            this.normalizeAddress(
              [item.addressLine1, item.addressLine2, item.barangay, item.cityMunicipality, item.province, item.region].filter(Boolean).join(', '),
            ) === normalizedAddress,
        )
        .sort((left, right) => Number(right.isBilling) - Number(left.isBilling) || Number(right.isDefault) - Number(left.isDefault))[0];
      partyAddressId = match?.id ?? null;
    }

    const projectCode = this.getText(formValues, 'projectRef');
    const projectName = this.getText(formValues, 'projectName');
    const project = projectCode
      ? await tx.projectMaintenance.findFirst({ where: { companyId, projectCode, deletedAt: null }, select: { id: true } })
      : projectName
        ? await tx.projectMaintenance.findFirst({ where: { companyId, projectName, deletedAt: null }, select: { id: true } })
        : null;

    const termName = this.getText(formValues, 'terms');
    const term = termName
      ? await tx.term.findFirst({
          where: { companyId, name: termName, deletedAt: null, dateMode: { not: 'HOUR' } },
          select: { id: true, name: true, dateMode: true, period: true },
        })
      : null;

    const responsibilityCenterCode = this.getText(formValues, 'resCenter');
    const responsibilityCenter = responsibilityCenterCode
      ? await tx.responsibilityCenter.findFirst({
          where: { companyId, OR: [{ code: responsibilityCenterCode }, { name: responsibilityCenterCode }], deletedAt: null },
          orderBy: { code: 'asc' },
          select: { id: true },
        })
      : null;

    const exchangeRateValue = this.getText(formValues, 'exchangeRate');
    const exchangeRate = /^\d+(\.\d+)?$/.test(exchangeRateValue) && Number(exchangeRateValue) > 0 ? exchangeRateValue : '1';

    return {
      partyId: party?.id ?? null,
      partyAddressId,
      contactPersonSnapshot: this.getText(formValues, 'contactPerson').slice(0, 255) || null,
      contactNoSnapshot: this.getText(formValues, 'contactNo').slice(0, 40) || null,
      addressSnapshot: address.slice(0, 500) || null,
      projectId: project?.id ?? null,
      termId: term?.id ?? null,
      termsSnapshot: (term?.name ?? termName).slice(0, 150) || null,
      // Official due date: SI Date + payment terms. Without a matching term, keep the submitted due date.
      dueDate: term ? calculateTermDueDate(new Date(dto.invoiceDate), term) : new Date(dto.dueDate),
      responsibilityCenterId: responsibilityCenter?.id ?? null,
      currencyCode: (this.getText(formValues, 'currency') || 'PHP').slice(0, 10),
      exchangeRate: new Prisma.Decimal(exchangeRate),
      salesPersonnel: this.getText(formValues, 'salesPersonnel').slice(0, 255) || null,
      remarks: this.getText(formValues, 'remarks').slice(0, 500) || null,
    };
  }

  private getText(values: Record<string, unknown>, key: string) {
    const value = values[key];
    return typeof value === 'string' ? value.trim() : '';
  }

  private normalizeAddress(value: string) {
    return value
      .toLocaleLowerCase()
      .replace(/\s+/g, ' ')
      .replace(/\s*,\s*/g, ', ')
      .trim();
  }

  // ---- Numbering controls ----

  private requiresBalancedEntries(status: string) {
    return status !== 'Draft' && status !== 'Cancelled' && status !== 'Disapproved';
  }

  private isTemporaryNumber(transactionNo: string) {
    return transactionNo.includes('TMP-');
  }

  private async isNumberIssued(
    tx: Prisma.TransactionClient,
    companyId: number,
    branchUnitId: number,
    transactionNo: string,
    scope: 'all' | 'branch' = 'branch',
    excludeId?: bigint,
  ) {
    const existing = await tx.salesInvoice.findFirst({
      where: { companyId, ...(scope === 'branch' ? { branchUnitId } : {}), transactionNo, ...(excludeId ? { id: { not: excludeId } } : {}) },
      select: { id: true },
    });
    return Boolean(existing);
  }

  private async assertTransactionNumberAvailable(
    tx: Prisma.TransactionClient,
    companyId: number,
    branchUnitId: number,
    transactionNo: string,
    excludeId?: bigint,
  ) {
    if (await this.isNumberIssued(tx, companyId, branchUnitId, transactionNo, 'branch', excludeId)) {
      throw new BadRequestException(`SI No ${transactionNo} is already used in this branch.`);
    }
  }

  /** MANUAL series: the typed SI No is used (no duplicates). AUTO series: a temporary number until approval or posting. */
  private async resolveInitialNumber(tx: Prisma.TransactionClient, companyId: number, branchUnitId: number, formValues: Record<string, unknown>) {
    const sequence = await resolveTransactionNumberSequenceForCompanyBranch(
      tx,
      { branchUnitId, companyId, moduleCode: 'SI', createDefaultIfMissing: true },
      this.core.numberingReferences(),
    );
    if (sequence.inputMode === TransactionNumberInputMode.MANUAL) {
      const typed = this.getText(formValues, 'transNo');
      if (!typed || this.isTemporaryNumber(typed)) {
        throw new BadRequestException('Enter the SI No; the Sales Invoice series is set to manual numbering.');
      }
      await this.assertTransactionNumberAvailable(tx, companyId, branchUnitId, typed);
      return typed;
    }
    return generateTemporaryTransactionNumberForCompanyBranch(tx, { branchUnitId, companyId, moduleCode: 'SI' }, this.core.numberingReferences());
  }

  /** Issues the next number from the configured SI series when a temporary-numbered invoice is posted. */
  private async issueOfficialNumber(tx: Prisma.TransactionClient, companyId: number, branchUnitId: number, transactionNo: string, recordId?: bigint) {
    if (!this.isTemporaryNumber(transactionNo)) return null;
    return resolveTransactionNumberForCompanyBranch(
      tx,
      {
        branchUnitId,
        companyId,
        moduleCode: 'SI',
        isIssued: (candidate, context) => this.isNumberIssued(tx, companyId, branchUnitId, candidate, context.scope, recordId),
      },
      this.core.numberingReferences(),
    );
  }

  private rethrowDuplicateNumber(error: unknown, transactionNo: string): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new BadRequestException(`SI No ${transactionNo} is already used in this branch.`);
    }
    throw error;
  }

  /** Voids an issued Sales Invoice with a reason. The number is kept and never reused. */
  async voidInvoice(user: AuthUser, id: string, reason: string) {
    const companyId = await this.getCompanyId(user);
    const recordId = parsePositiveBigIntId(id);
    const existing = await this.findRecord(companyId, recordId);
    const trimmed = (reason ?? '').trim();
    if (trimmed.length < 3 || trimmed.length > 500) throw new BadRequestException('Enter a void reason of 3 to 500 characters.');
    if (existing.status === 'Cancelled') throw new BadRequestException(`${existing.transactionNo} is already voided.`);
    const voidedAt = new Date().toISOString();
    const saved = await this.prisma.$transaction(async (tx) => {
      const voided = await tx.salesInvoice.update({
        where: { id: recordId },
        data: {
          status: 'Cancelled',
          formValues: {
            ...(existing.formValues as Record<string, unknown>),
            status: 'Cancelled',
            void: { reason: trimmed, voidedAt, voidedByUserId: user.id, voidedByName: this.userLabel(user) },
          },
          updatedByUserId: user.id,
        },
      });
      await setSalesInvoiceJournalStatus(tx, companyId, recordId, 'Cancelled');
      return voided;
    });
    await this.writeAudit(user, companyId, saved.id, saved.transactionNo, 'VOID', `SI No ${saved.transactionNo} voided: ${trimmed}`, 'Cancelled');
    return { invoice: this.map(saved), message: 'Sales invoice voided.' };
  }

  /** Issued SI numbers in a branch (voided ones included) with gaps in the configured series. */
  async getNumberRegister(user: AuthUser, branchUnitIdParam: number) {
    const companyId = await this.getCompanyId(user);
    const branchUnitId = await this.resolveBranch(companyId, branchUnitIdParam);
    const records = await this.prisma.salesInvoice.findMany({
      where: { companyId, branchUnitId, deletedAt: null, NOT: { transactionNo: { contains: 'TMP-' } } },
      select: { id: true, transactionNo: true, invoiceDate: true, customerName: true, status: true, approvedAt: true, createdAt: true, formValues: true },
    });
    const rows = records
      .map((record) => {
        const values =
          record.formValues && typeof record.formValues === 'object' && !Array.isArray(record.formValues) ? (record.formValues as Record<string, unknown>) : {};
        const voidInfo = values.void && typeof values.void === 'object' ? (values.void as Record<string, unknown>) : null;
        const isVoided = record.status === 'Cancelled';
        return {
          id: record.id.toString(),
          transactionNo: record.transactionNo,
          invoiceDate: record.invoiceDate.toISOString().slice(0, 10),
          customerName: record.customerName,
          status: isVoided ? 'Voided' : 'Issued',
          documentStatus: record.status,
          issuedAt: (record.approvedAt ?? record.createdAt).toISOString(),
          voidedAt: isVoided && typeof voidInfo?.voidedAt === 'string' ? voidInfo.voidedAt : null,
          voidedBy: isVoided && typeof voidInfo?.voidedByName === 'string' ? voidInfo.voidedByName : null,
          voidReason: isVoided && typeof voidInfo?.reason === 'string' ? voidInfo.reason : null,
        };
      })
      .sort((left, right) => left.transactionNo.localeCompare(right.transactionNo, undefined, { numeric: true }));
    // No SI series yet (nothing configured) means no gap check.
    const sequence = await resolveTransactionNumberSequenceForCompanyBranch(
      this.prisma as unknown as Prisma.TransactionClient,
      { branchUnitId, companyId, moduleCode: 'SI' },
      this.core.numberingReferences(),
    ).catch(() => null);
    return {
      branchUnitId,
      rows,
      gaps: sequence
        ? this.findNumberGaps(
            rows.map((row) => row.transactionNo),
            sequence,
          )
        : [],
    };
  }

  private findNumberGaps(numbers: string[], sequence: { prefix: string; suffix: string; padding: number }) {
    const running = numbers
      .filter((value) => value.startsWith(sequence.prefix) && value.endsWith(sequence.suffix))
      .map((value) => value.slice(sequence.prefix.length, value.length - sequence.suffix.length || undefined))
      .filter((value) => /^\d+$/.test(value))
      .map(Number);
    if (running.length < 2) return [];
    const issued = new Set(running);
    const gaps: string[] = [];
    for (let value = Math.min(...running) + 1; value < Math.max(...running) && gaps.length < 500; value += 1) {
      if (!issued.has(value)) gaps.push(formatTransactionNumber(sequence, value));
    }
    return gaps;
  }

  private userLabel(user: AuthUser) {
    const candidate = user as unknown as { name?: unknown; fullName?: unknown; email?: unknown };
    for (const value of [candidate.name, candidate.fullName, candidate.email]) if (typeof value === 'string' && value.trim()) return value.trim();
    return `User ${user.id}`;
  }

  private async writeIssuedAudit(user: AuthUser, companyId: number, record: { id: bigint; status: string }, issued: { from: string; to: string }) {
    await this.writeAudit(user, companyId, record.id, issued.to, 'NUMBER_ISSUED', `SI No ${issued.to} issued (was ${issued.from}).`, record.status);
  }

  private async writeAudit(user: AuthUser, companyId: number, id: bigint, transactionNo: string, action: string, description: string, status: string) {
    await this.core.createAuditLog({
      data: {
        actorUserId: user.id,
        companyId,
        action,
        entityType: 'SalesInvoice',
        entityId: id.toString(),
        metadata: { description, module: 'Sales Invoice', referenceNo: transactionNo, status },
      },
    });
  }

  private map(record: Prisma.SalesInvoiceGetPayload<Record<string, never>>) {
    const values = {
      ...(record.formValues as Record<string, unknown>),
      address: record.addressSnapshot ?? (record.formValues as Record<string, unknown>).address ?? '',
      contactPerson: record.contactPersonSnapshot ?? (record.formValues as Record<string, unknown>).contactPerson ?? '',
      contactNo: record.contactNoSnapshot ?? (record.formValues as Record<string, unknown>).contactNo ?? '',
      currency: record.currencyCode ?? 'PHP',
      exchangeRate: record.exchangeRate?.toString() ?? '1',
      salesPersonnel: record.salesPersonnel ?? (record.formValues as Record<string, unknown>).salesPersonnel ?? '',
      remarks: record.remarks ?? (record.formValues as Record<string, unknown>).remarks ?? '',
      terms: record.termsSnapshot ?? (record.formValues as Record<string, unknown>).terms ?? '',
      invoiceNo: record.transactionNo,
      transNo: record.transactionNo,
    };
    return {
      ...values,
      id: record.id.toString(),
      transactionNo: record.transactionNo,
      customerName: record.customerName,
      invoiceDate: record.invoiceDate.toISOString(),
      dueDate: record.dueDate.toISOString(),
      grossAmount: Number(record.grossAmount),
      status: record.status,
      approvedAt: record.approvedAt?.toISOString() ?? null,
      formValues: values,
      attachments: record.attachments,
    };
  }

  private getDescription(metadata: Prisma.JsonValue | null) {
    if (metadata && !Array.isArray(metadata) && typeof metadata === 'object' && 'description' in metadata && typeof metadata.description === 'string') {
      return metadata.description;
    }
    return null;
  }
}
