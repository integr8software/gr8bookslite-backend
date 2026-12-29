import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { BankDepositStatus, BankReconciliationLineStatus, ChartAccountStatus, Prisma } from '#gr8neo/prisma/books';
import { AccessScopeLevel, MembershipRole, MembershipStatus } from '#gr8neo/prisma/core';
import { AppRole } from '../../../common/enums/app-role.enum';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { parsePositiveBigIntId } from '../../../common/utils/id.util';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { ClearBankStatementLineDto, ConfirmBankStatementCheckDto, SaveBankStatementDto } from './dto/bank-reconciliation.dto';
import { matchBankStatementDeposits } from './bank-reconciliation-matching';
import {
  CheckReleasableStatuses,
  DisbursementVoucherCheckReleaseService,
} from '../../cash-disbursements/disbursement-voucher/services/disbursement-voucher-check-release.service';
import { listDisbursementVoucherChecks, normalizeCheckNo } from '../../cash-disbursements/disbursement-voucher/utils/disbursement-voucher-checks.util';
import { loadEsm } from 'load-esm';
import type { UploadedOcrDocumentFile } from '../../ocr/types/uploaded-ocr-document-file.type';
import { OCR_UPLOAD_CONFIG, declaredOcrMimeMatchesContent, isAllowedDeclaredOcrMimeType } from '../../ocr/ocr-upload.config';
import { AwsTextractService } from '../../ocr/providers/aws-textract.service';

const detailInclude = {
  bankAccount: { select: { bankName: true, accountNumber: true } },
  lines: { orderBy: { rowNo: 'asc' }, include: { bankDeposit: { select: { depositNo: true } }, checkVoucher: { select: { transactionNo: true } } } },
  events: { orderBy: { createdAt: 'asc' } },
} as const;
type Detail = Prisma.BankReconciliationGetPayload<{ include: typeof detailInclude }>;

@Injectable()
export class BankReconciliationService {
  constructor(
    private readonly provider: BooksPrismaService,
    private readonly core: CoreLookupService,
    private readonly checkRelease: DisbursementVoucherCheckReleaseService,
    private readonly textract: AwsTextractService,
  ) {}
  private get db() {
    return this.provider.persistence;
  }

  async extractStatement(user: AuthUser, file: UploadedOcrDocumentFile | undefined) {
    await this.authorize(user, PermissionAction.CREATE);
    if (!file?.buffer?.length) throw new BadRequestException('Choose a PDF, JPEG, or PNG bank statement.');
    if (file.buffer.length > OCR_UPLOAD_CONFIG.maxFileSizeBytes) throw new BadRequestException('The bank statement must be 10 MB or smaller.');
    const mime = file.mimetype?.toLowerCase();
    if (!mime || !isAllowedDeclaredOcrMimeType(mime)) throw new BadRequestException('Only PDF, JPEG, and PNG bank statements are supported.');
    const { fileTypeFromBuffer } = await loadEsm<typeof import('file-type')>('file-type');
    const detected = await fileTypeFromBuffer(file.buffer);
    if (!detected || !OCR_UPLOAD_CONFIG.allowedContentTypes.has(detected.mime) || !declaredOcrMimeMatchesContent(mime, detected.mime)) {
      throw new BadRequestException('The statement content does not match a supported PDF or image file.');
    }

    let extractedRows = mime === 'application/pdf' ? await this.extractSearchablePdfRows(file.buffer) : [];
    if (extractedRows.length < 2) {
      const result = await this.textract.analyzeTables(file.buffer);
      const blocks = result.Blocks ?? [];
      const byId = new Map(blocks.filter((block) => block.Id).map((block) => [block.Id!, block]));
      const rows = new Map<number, Map<number, string>>();
      for (const table of blocks.filter((block) => block.BlockType === 'TABLE')) {
        for (const relation of table.Relationships ?? []) {
          if (relation.Type !== 'CHILD') continue;
          for (const id of relation.Ids ?? []) {
            const cell = byId.get(id);
            if (cell?.BlockType !== 'CELL' || !cell.RowIndex || !cell.ColumnIndex) continue;
            const text = (cell.Relationships ?? [])
              .filter((item) => item.Type === 'CHILD')
              .flatMap((item) => item.Ids ?? [])
              .map((childId) => byId.get(childId)?.Text ?? '')
              .filter(Boolean)
              .join(' ');
            const row = rows.get(cell.RowIndex) ?? new Map<number, string>();
            row.set(cell.ColumnIndex, text);
            rows.set(cell.RowIndex, row);
          }
        }
      }
      extractedRows = [...rows.entries()]
        .sort(([a], [b]) => a - b)
        .map(([, cells]) => {
          const maxColumn = Math.max(...cells.keys());
          return Array.from({ length: maxColumn }, (_, index) => cells.get(index + 1) ?? '');
        })
        .filter((row) => row.some(Boolean));
    }
    if (extractedRows.length < 2) throw new BadRequestException('No readable transaction table was found. Use a clear statement image or a searchable PDF.');
    return { rows: extractedRows };
  }

  private async extractSearchablePdfRows(buffer: Buffer): Promise<string[][]> {
    try {
      const pdfjs = await loadEsm<typeof import('pdfjs-dist/legacy/build/pdf.mjs')>('pdfjs-dist/legacy/build/pdf.mjs');
      const document = await pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true, verbosity: 0 }).promise;
      let detectedHeaders: string[] = [];
      let detectedCenters: number[] = [];
      let currentDate = '';
      let transactionDescriptionColumn = -1;
      let debitColumn = -1;
      let creditColumn = -1;
      let referenceColumn = -1;
      let statementLayout = false;
      let dateColumn = 0;
      const extractedRows: string[][] = [];
      for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
        const page = await document.getPage(pageNumber);
        const content = await page.getTextContent();
        const groups = new Map<number, Array<{ x: number; text: string }>>();
        for (const item of content.items) {
          if (!('str' in item) || !item.str.trim()) continue;
          const y = Math.round(item.transform[5] / 3) * 3;
          const line = groups.get(y) ?? [];
          line.push({ x: item.transform[4], text: item.str.trim() });
          groups.set(y, line);
        }
        const orderedLines = [...groups.entries()].sort(([a], [b]) => b - a).map(([y, items]) => ({ y, items: items.sort((a, b) => a.x - b.x) }));
        const headerIndex = orderedLines.findIndex(({ items }) => {
          const header = items.map(({ text }) => text.toLowerCase()).join(' ');
          return /date/.test(header) && /debit|withdraw|paid out|credit|deposit|paid in|amount/.test(header);
        });
        if (headerIndex >= 0) {
          const header = orderedLines[headerIndex];
          const centers = header.items.flatMap(({ x, text }, index) => {
            if (/description.*debit|debit.*description/i.test(text) && header.items[index + 1]) {
              return [x, (x + header.items[index + 1].x) / 2];
            }
            return [x];
          });
          if (centers.length < 2) continue;
          if (!detectedHeaders.length) {
            detectedHeaders = header.items.map(({ text }) => text);
            const findColumn = (pattern: RegExp) => {
              const index = header.items.findIndex(({ text }) => pattern.test(text));
              if (index < 0) return -1;
              if (/debit|withdraw|paid out/i.test(pattern.source) && /description.*debit|debit.*description/i.test(header.items[index].text)) return index + 1;
              let column = 0;
              for (let candidate = 1; candidate < centers.length; candidate += 1) {
                if (Math.abs(header.items[index].x - centers[candidate]) < Math.abs(header.items[index].x - centers[column])) column = candidate;
              }
              return column;
            };
            transactionDescriptionColumn = findColumn(/description|details|particular|narrative/i);
            debitColumn = findColumn(/debit|withdraw|paid out/i);
            creditColumn = findColumn(/credit|deposit|paid in/i);
            referenceColumn = findColumn(/reference|trace|check no/i);
            statementLayout = transactionDescriptionColumn >= 0 && debitColumn >= 0 && creditColumn >= 0 && referenceColumn < 0;
          }
          dateColumn = Math.max(
            0,
            header.items.findIndex(({ text }) => /date/i.test(text)),
          );
          detectedCenters = centers;
        }
        if (!detectedCenters.length) continue;
        const firstLine = headerIndex >= 0 ? headerIndex + 1 : 0;
        for (const line of orderedLines.slice(firstLine)) {
          const cells = Array.from({ length: detectedCenters.length }, () => '');
          for (const item of line.items) {
            let column = 0;
            for (let index = 1; index < detectedCenters.length && item.x >= detectedCenters[index]; index += 1) column = index;
            cells[column] = [cells[column], item.text].filter(Boolean).join(' ');
          }
          const dateText = cells[dateColumn]?.trim() ?? '';
          const hasDate = /^(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{1,2}[A-Za-z]{3,9}\d{2,4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4})$/.test(
            dateText,
          );
          if (hasDate) currentDate = dateText;
          if (statementLayout) {
            const amountPattern = /^(?:(?:PHP|₱|P)\s*)?-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?(?:\s*(?:PHP|₱|P))?$/i;
            const debit = cells[debitColumn]?.trim() ?? '';
            const credit = cells[creditColumn]?.trim() ?? '';
            const description = cells[transactionDescriptionColumn]?.trim() ?? '';
            const hasAmount = amountPattern.test(debit) || amountPattern.test(credit);
            if (hasAmount && currentDate) {
              extractedRows.push([currentDate, '', description, debit, credit]);
            } else if (description && extractedRows.length && /^[A-Z0-9]{1,12}[_-][A-Z0-9_-]{3,}$/i.test(description)) {
              extractedRows[extractedRows.length - 1][1] = description;
            }
          } else if (cells.some(Boolean) && hasDate) extractedRows.push(cells);
        }
      }
      const outputHeaders = statementLayout ? ['Date', 'Reference', 'Description', 'Debit', 'Credit'] : detectedHeaders;
      return outputHeaders.length && extractedRows.length ? [outputHeaders, ...extractedRows] : [];
    } catch {
      return [];
    }
  }

  async list(user: AuthUser, branchUnitId: number) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    await this.assertBranch(user, companyId, branchUnitId);
    const rows = await this.db.bankReconciliation.findMany({
      where: { companyId, branchUnitId },
      include: {
        bankAccount: { select: { bankName: true, accountNumber: true } },
        _count: { select: { lines: true } },
        lines: { where: { bankDepositId: { not: null } }, select: { bankDepositId: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => ({
      id: row.id.toString(),
      bankAccountId: row.bankAccountId.toString(),
      bankName: row.bankAccount.bankName,
      accountNumber: row.bankAccount.accountNumber,
      endingDate: row.endingDate.toISOString().slice(0, 10),
      statementEndingBalance: Number(row.statementEndingBalance),
      statementFileName: row.statementFileName,
      lineCount: row._count.lines,
      clearedDepositIds: row.lines.map((line) => line.bankDepositId?.toString()).filter((id): id is string => Boolean(id)),
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async bookBalance(user: AuthUser, branchUnitId: number, bankAccountIdText: string, endingDateText: string) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    await this.assertBranch(user, companyId, branchUnitId);
    const bankAccountId = parsePositiveBigIntId(bankAccountIdText);
    const endingDate = this.date(endingDateText);
    const bank = await this.db.bankAccount.findFirst({
      where: { id: bankAccountId, companyId },
      select: { coaId: true, currencyCode: true },
    });
    if (!bank) throw new NotFoundException('Bank account not found.');
    const endExclusive = new Date(endingDate.getTime() + 86_400_000);
    const totals = await this.db.journalEntryDetail.aggregate({
      where: {
        companyId,
        accountId: bank.coaId,
        journalEntryHeader: {
          companyId,
          branchUnitId,
          status: 'Posted',
          transactionDate: { lt: endExclusive },
        },
      },
      _sum: { debit: true, credit: true },
    });
    const totalDebit = Number(totals._sum.debit ?? 0);
    const totalCredit = Number(totals._sum.credit ?? 0);
    return {
      bankAccountId: bankAccountId.toString(),
      branchUnitId,
      endingDate: endingDateText,
      currencyCode: bank.currencyCode,
      totalDebit,
      totalCredit,
      bookBalance: Math.round((totalDebit - totalCredit) * 100) / 100,
    };
  }

  async releasedCheckCandidates(user: AuthUser, branchUnitId: number, bankAccountIdText: string, endingDateText: string) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    await this.assertBranch(user, companyId, branchUnitId);
    const bankAccountId = parsePositiveBigIntId(bankAccountIdText);
    const endingDate = this.date(endingDateText);
    const endExclusive = new Date(endingDate.getTime() + 86_400_000);
    const bank = await this.db.bankAccount.findFirst({
      where: { id: bankAccountId, companyId },
      select: { coaId: true, coa: { select: { accountCode: true } } },
    });
    if (!bank) throw new NotFoundException('Bank account not found.');
    const vouchers = await this.db.disbursementVoucher.findMany({
      where: {
        companyId,
        branchUnitId,
        deletedAt: null,
        status: { in: CheckReleasableStatuses },
        OR: [
          { creditAccountId: bank.coaId },
          // Older DVs can have the selected bank only in paymentDetails, while
          // their header creditAccountId was left null by the form payload.
          { paymentDetails: { path: ['bankAccountCode'], equals: bank.coa.accountCode } },
        ],
        documentDate: { lte: endingDate },
      },
      select: {
        id: true,
        transactionNo: true,
        amount: true,
        documentDate: true,
        creditAccountId: true,
        partyNameSnapshot: true,
        paymentDetails: true,
        details: {
          select: { accountId: true, checkNo: true, checkDate: true, credit: true, debit: true, netPayableAmount: true, partyNameSnapshot: true },
          orderBy: { lineNumber: 'asc' },
        },
        checkReleases: { select: { checkNo: true, status: true, releasedAt: true } },
      },
      orderBy: { documentDate: 'desc' },
    });
    return vouchers.flatMap((voucher) =>
      listDisbursementVoucherChecks(voucher).flatMap((check) => {
        const release = voucher.checkReleases.find((item) => normalizeCheckNo(item.checkNo) === normalizeCheckNo(check.checkNo));
        if (
          !release ||
          release.status !== 'RELEASED' ||
          !release.releasedAt ||
          release.releasedAt >= endExclusive ||
          (check.checkDate && /^\d{4}-\d{2}-\d{2}$/.test(check.checkDate) && check.checkDate > endingDateText) ||
          check.amount <= 0
        )
          return [];
        return [
          {
            id: `DV:${voucher.id}:${normalizeCheckNo(check.checkNo)}`,
            voucherId: voucher.id.toString(),
            voucherNo: voucher.transactionNo,
            checkNo: check.checkNo,
            checkDate: check.checkDate,
            payee: check.payee,
            amount: check.amount,
            releasedAt: release.releasedAt.toISOString(),
          },
        ];
      }),
    );
  }

  async one(user: AuthUser, id: string) {
    const companyId = await this.authorize(user, PermissionAction.VIEW);
    return this.load(user, companyId, id);
  }

  private async load(user: AuthUser, companyId: number, id: string) {
    const row = await this.db.bankReconciliation.findFirst({ where: { id: parsePositiveBigIntId(id), companyId }, include: detailInclude });
    if (!row) throw new NotFoundException('Bank reconciliation not found.');
    this.assertBranchAccess(user, row.branchUnitId);
    return this.map(row);
  }

  async saveStatement(user: AuthUser, dto: SaveBankStatementDto) {
    const companyId = await this.authorize(user, PermissionAction.CREATE);
    await this.assertBranch(user, companyId, dto.branchUnitId);
    const bankAccountId = parsePositiveBigIntId(dto.bankAccountId);
    const endingDate = this.date(dto.endingDate);
    if (!dto.statementFileName.trim()) throw new BadRequestException('Statement file name is required.');
    if (!Number.isFinite(dto.statementEndingBalance) || dto.statementEndingBalance < 0)
      throw new BadRequestException('Statement ending balance must be a valid non-negative amount.');
    const rows = new Set<number>();
    const lines = dto.lines.map((line) => {
      const statementDate = this.date(line.date);
      if (statementDate > endingDate) throw new BadRequestException(`Statement row ${line.row} is after the BR date.`);
      if (rows.has(line.row)) throw new BadRequestException('Statement row numbers must be unique.');
      rows.add(line.row);
      if (
        !Number.isFinite(line.debit) ||
        !Number.isFinite(line.credit) ||
        line.debit < 0 ||
        line.credit < 0 ||
        (line.debit > 0 && line.credit > 0) ||
        (line.debit === 0 && line.credit === 0)
      )
        throw new BadRequestException(`Statement row ${line.row} must have either a debit or a credit.`);
      return {
        row: line.row,
        date: line.date,
        statementDate,
        reference: line.reference.trim(),
        description: line.description.trim(),
        debit: line.debit,
        credit: line.credit,
      };
    });
    const statementHash = createHash('sha256')
      .update(JSON.stringify(lines.map((line) => JSON.stringify([line.date, line.reference.toUpperCase(), line.description, line.debit, line.credit])).sort()))
      .digest('hex');

    try {
      const id = await this.db.$transaction(async (tx) => {
        const lockKey = (9093n << 32n) + bankAccountId;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockKey})`;
        const bank = await tx.bankAccount.findFirst({ where: { id: bankAccountId, companyId, status: ChartAccountStatus.ACTIVE }, select: { id: true } });
        if (!bank) throw new BadRequestException('Select an active company bank account.');
        const deposits = await tx.bankDeposit.findMany({
          where: { companyId, branchUnitId: dto.branchUnitId, bankAccountId, status: BankDepositStatus.POSTED, depositDate: { lte: endingDate } },
          select: { id: true, depositNo: true, depositSlipNo: true, totalAmount: true, depositDate: true },
        });
        const occupied = await tx.bankReconciliationLine.findMany({
          where: { bankDepositId: { in: deposits.map((deposit) => deposit.id) } },
          select: { bankDepositId: true },
        });
        const occupiedIds = new Set(occupied.map((line) => line.bankDepositId?.toString()));
        const eligible = deposits.filter((deposit) => !occupiedIds.has(deposit.id.toString()));
        const matches = matchBankStatementDeposits(
          lines,
          eligible.map((deposit) => ({
            id: deposit.id.toString(),
            depositNo: deposit.depositNo,
            depositSlipNo: deposit.depositSlipNo,
            amount: Number(deposit.totalAmount),
            date: deposit.depositDate.toISOString().slice(0, 10),
          })),
        );
        const created = await tx.bankReconciliation.create({
          data: {
            companyId,
            branchUnitId: dto.branchUnitId,
            bankAccountId,
            endingDate,
            statementEndingBalance: new Prisma.Decimal(dto.statementEndingBalance),
            statementFileName: dto.statementFileName.trim(),
            statementHash,
            createdByUserId: user.id,
          },
        });
        const clearedAt = new Date();
        await tx.bankReconciliationLine.createMany({
          data: lines.map((line, index) => ({
            reconciliationId: created.id,
            rowNo: line.row,
            statementDate: line.statementDate,
            reference: line.reference,
            description: line.description,
            debit: line.debit,
            credit: line.credit,
            status: matches[index].status,
            bankDepositId: matches[index].depositId ? BigInt(matches[index].depositId) : null,
            clearedByUserId: matches[index].depositId ? user.id : null,
            clearedAt: matches[index].depositId ? clearedAt : null,
          })),
        });
        const savedLines = await tx.bankReconciliationLine.findMany({ where: { reconciliationId: created.id }, select: { id: true, bankDepositId: true } });
        await tx.bankReconciliationEvent.createMany({
          data: [
            { reconciliationId: created.id, action: 'IMPORT', actorUserId: user.id },
            ...savedLines
              .filter((line) => line.bankDepositId)
              .map((line) => ({
                reconciliationId: created.id,
                lineId: line.id,
                action: 'AUTO_CLEAR',
                actorUserId: user.id,
                bankDepositId: line.bankDepositId,
              })),
          ],
        });
        return created.id;
      });
      return this.load(user, companyId, id.toString());
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new ConflictException('This statement or one of its deposits has already been reconciled. Refresh and review the saved records.');
      throw error;
    }
  }

  async clear(user: AuthUser, id: string, lineId: string, dto: ClearBankStatementLineDto) {
    const companyId = await this.authorize(user, PermissionAction.UPDATE);
    const reconciliationId = parsePositiveBigIntId(id);
    const statementLineId = parsePositiveBigIntId(lineId);
    const depositId = parsePositiveBigIntId(dto.bankDepositId);
    try {
      await this.db.$transaction(async (tx) => {
        const reconciliation = await tx.bankReconciliation.findFirst({ where: { id: reconciliationId, companyId } });
        if (!reconciliation) throw new NotFoundException('Bank reconciliation not found.');
        this.assertBranchAccess(user, reconciliation.branchUnitId);
        const line = await tx.bankReconciliationLine.findFirst({ where: { id: statementLineId, reconciliationId } });
        if (!line) throw new NotFoundException('Statement line not found.');
        if (line.bankDepositId || line.status === BankReconciliationLineStatus.UNSUPPORTED || Number(line.credit) <= 0)
          throw new BadRequestException('Only an uncleared credit line can be matched with a deposit.');
        const deposit = await tx.bankDeposit.findFirst({
          where: {
            id: depositId,
            companyId,
            branchUnitId: reconciliation.branchUnitId,
            bankAccountId: reconciliation.bankAccountId,
            status: BankDepositStatus.POSTED,
            depositDate: { lte: reconciliation.endingDate },
          },
        });
        if (!deposit || Number(deposit.totalAmount) !== Number(line.credit))
          throw new BadRequestException('Choose a posted deposit with the same amount, bank, branch, and cutoff date.');
        const updated = await tx.bankReconciliationLine.updateMany({
          where: { id: statementLineId, reconciliationId, bankDepositId: null },
          data: { bankDepositId: depositId, status: BankReconciliationLineStatus.CLEARED, clearedByUserId: user.id, clearedAt: new Date() },
        });
        if (updated.count !== 1) throw new ConflictException('Statement line changed. Refresh and try again.');
        await tx.bankReconciliationEvent.create({
          data: {
            reconciliationId,
            lineId: statementLineId,
            action: 'MANUAL_CLEAR',
            actorUserId: user.id,
            bankDepositId: depositId,
          },
        });
      });
      return this.load(user, companyId, id);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new ConflictException('This deposit is already cleared in another reconciliation.');
      throw error;
    }
  }

  async unclear(user: AuthUser, id: string, lineId: string) {
    const companyId = await this.authorize(user, PermissionAction.UPDATE);
    const reconciliationId = parsePositiveBigIntId(id);
    const statementLineId = parsePositiveBigIntId(lineId);
    await this.db.$transaction(async (tx) => {
      const reconciliation = await tx.bankReconciliation.findFirst({ where: { id: reconciliationId, companyId } });
      if (!reconciliation) throw new NotFoundException('Bank reconciliation not found.');
      this.assertBranchAccess(user, reconciliation.branchUnitId);
      const line = await tx.bankReconciliationLine.findFirst({ where: { id: statementLineId, reconciliationId } });
      if (!line || !line.bankDepositId) throw new BadRequestException('Statement line is not cleared.');
      const updated = await tx.bankReconciliationLine.updateMany({
        where: { id: statementLineId, reconciliationId, bankDepositId: line.bankDepositId },
        data: { bankDepositId: null, status: BankReconciliationLineStatus.REVIEW, clearedByUserId: null, clearedAt: null },
      });
      if (updated.count !== 1) throw new ConflictException('Statement line changed. Refresh and try again.');
      await tx.bankReconciliationEvent.create({
        data: {
          reconciliationId,
          lineId: statementLineId,
          action: 'UNCLEAR',
          actorUserId: user.id,
          bankDepositId: line.bankDepositId,
        },
      });
    });
    return this.load(user, companyId, id);
  }

  async confirmCheck(user: AuthUser, id: string, lineId: string, dto: ConfirmBankStatementCheckDto) {
    const companyId = await this.authorize(user, PermissionAction.UPDATE);
    const reconciliationId = parsePositiveBigIntId(id);
    const statementLineId = parsePositiveBigIntId(lineId);
    const voucherId = parsePositiveBigIntId(dto.voucherId);
    const selectedCheckNo = normalizeCheckNo(dto.checkNo);
    if (!selectedCheckNo) throw new BadRequestException('Select a released check.');
    try {
      await this.db.$transaction(async (tx) => {
        const reconciliation = await tx.bankReconciliation.findFirst({ where: { id: reconciliationId, companyId } });
        if (!reconciliation) throw new NotFoundException('Bank reconciliation not found.');
        this.assertBranchAccess(user, reconciliation.branchUnitId);
        const line = await tx.bankReconciliationLine.findFirst({ where: { id: statementLineId, reconciliationId } });
        if (!line) throw new NotFoundException('Statement line not found.');
        if (line.bankDepositId || line.checkVoucherId || Number(line.debit) <= 0 || line.status !== BankReconciliationLineStatus.UNSUPPORTED)
          throw new BadRequestException('Only an unmatched bank withdrawal can be confirmed against a check.');
        if (normalizeCheckNo(line.reference) !== selectedCheckNo) throw new BadRequestException('The SOA reference must match the selected check number.');
        const statementDay = line.statementDate.toISOString().slice(0, 10);
        const endOfStatementDay = new Date(`${statementDay}T23:59:59.999+08:00`);
        const now = new Date();
        if (new Date(`${statementDay}T00:00:00+08:00`) > now) throw new BadRequestException('A future SOA line cannot clear a check.');
        const clearedAt = endOfStatementDay < now ? endOfStatementDay : now;
        const bank = await tx.bankAccount.findFirst({ where: { id: reconciliation.bankAccountId, companyId }, select: { coaId: true } });
        if (!bank) throw new NotFoundException('Bank account not found.');
        const vouchers = await tx.disbursementVoucher.findMany({
          where: {
            companyId,
            branchUnitId: reconciliation.branchUnitId,
            creditAccountId: bank.coaId,
            deletedAt: null,
            status: { in: CheckReleasableStatuses },
            documentDate: { lte: line.statementDate },
          },
          select: {
            id: true,
            amount: true,
            documentDate: true,
            creditAccountId: true,
            partyNameSnapshot: true,
            paymentDetails: true,
            details: {
              select: { accountId: true, checkNo: true, checkDate: true, credit: true, debit: true, netPayableAmount: true, partyNameSnapshot: true },
              orderBy: { lineNumber: 'asc' },
            },
            checkReleases: { select: { checkNo: true, status: true, releasedAt: true } },
          },
        });
        const candidates = vouchers.flatMap((voucher) =>
          listDisbursementVoucherChecks(voucher).flatMap((check) => {
            const release = voucher.checkReleases.find((item) => normalizeCheckNo(item.checkNo) === normalizeCheckNo(check.checkNo));
            if (
              normalizeCheckNo(check.checkNo) !== selectedCheckNo ||
              check.amount !== Number(line.debit) ||
              !release ||
              release.status !== 'RELEASED' ||
              !release.releasedAt ||
              release.releasedAt > clearedAt ||
              (check.checkDate && /^\d{4}-\d{2}-\d{2}$/.test(check.checkDate) && check.checkDate > statementDay)
            )
              return [];
            return [{ voucherId: voucher.id, checkNo: check.checkNo }];
          }),
        );
        if (candidates.length !== 1 || candidates[0].voucherId !== voucherId)
          throw new BadRequestException('The check match is missing or ambiguous. Refresh the SOA and review it.');
        const lockKey = (9094n << 32n) + voucherId;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockKey})`;
        await this.checkRelease.applyStatus(
          user,
          companyId,
          voucherId,
          {
            checkNo: candidates[0].checkNo,
            status: 'CLEARED',
            clearedAt: clearedAt.toISOString(),
            remarks: `Cleared from Bank Reconciliation ${reconciliationId}, SOA row ${line.rowNo}.`,
          },
          tx,
        );
        const updated = await tx.bankReconciliationLine.updateMany({
          where: { id: statementLineId, reconciliationId, bankDepositId: null, checkVoucherId: null, status: BankReconciliationLineStatus.UNSUPPORTED },
          data: {
            checkVoucherId: voucherId,
            checkNo: selectedCheckNo,
            status: BankReconciliationLineStatus.CLEARED,
            clearedByUserId: user.id,
            clearedAt,
          },
        });
        if (updated.count !== 1) throw new ConflictException('Statement line changed. Refresh and try again.');
        await tx.bankReconciliationEvent.create({
          data: {
            reconciliationId,
            lineId: statementLineId,
            action: 'CONFIRM_CHECK_CLEAR',
            actorUserId: user.id,
            checkVoucherId: voucherId,
            checkNo: selectedCheckNo,
          },
        });
      });
      return this.load(user, companyId, id);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new ConflictException('This check is already cleared in another bank reconciliation.');
      throw error;
    }
  }

  private map(row: Detail) {
    return {
      id: row.id.toString(),
      bankAccountId: row.bankAccountId.toString(),
      bankName: row.bankAccount.bankName,
      accountNumber: row.bankAccount.accountNumber,
      branchUnitId: row.branchUnitId,
      endingDate: row.endingDate.toISOString().slice(0, 10),
      statementEndingBalance: Number(row.statementEndingBalance),
      statementFileName: row.statementFileName,
      createdAt: row.createdAt.toISOString(),
      lines: row.lines.map((line) => ({
        id: line.id.toString(),
        row: line.rowNo,
        date: line.statementDate.toISOString().slice(0, 10),
        reference: line.reference,
        description: line.description,
        debit: Number(line.debit),
        credit: Number(line.credit),
        status: line.status,
        bankDepositId: line.bankDepositId?.toString() ?? null,
        depositNo: line.bankDeposit?.depositNo ?? null,
        checkVoucherId: line.checkVoucherId?.toString() ?? null,
        checkNo: line.checkNo,
        checkVoucherNo: line.checkVoucher?.transactionNo ?? null,
        clearedAt: line.clearedAt?.toISOString() ?? null,
      })),
      events: row.events.map((event) => ({
        id: event.id.toString(),
        action: event.action,
        lineId: event.lineId?.toString() ?? null,
        bankDepositId: event.bankDepositId?.toString() ?? null,
        checkVoucherId: event.checkVoucherId?.toString() ?? null,
        checkNo: event.checkNo,
        actorUserId: event.actorUserId,
        createdAt: event.createdAt.toISOString(),
      })),
    };
  }

  private date(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException('Use YYYY-MM-DD dates.');
    const date = new Date(`${value}T00:00:00Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new BadRequestException('Use valid YYYY-MM-DD dates.');
    return date;
  }

  private async authorize(user: AuthUser, action: PermissionAction) {
    const companyId = user.companyId;
    if (!companyId) throw new BadRequestException('Select an active company first.');
    await this.core.assertCompanyAccess(user, companyId);
    const reserved =
      user.role === AppRole.SUPER_ADMIN ||
      (user.membershipStatus === MembershipStatus.ACTIVE && (user.role === AppRole.ADMIN || user.membershipRole === MembershipRole.ADMIN));
    if (!reserved && !user.permissions.includes(`BR:${action}`)) throw new ForbiddenException('You do not have permission to manage bank reconciliations.');
    return companyId;
  }

  private assertBranchAccess(user: AuthUser, branchUnitId: number) {
    const reserved =
      user.role === AppRole.SUPER_ADMIN ||
      (user.membershipStatus === MembershipStatus.ACTIVE && (user.role === AppRole.ADMIN || user.membershipRole === MembershipRole.ADMIN));
    if (!reserved && user.accessScope !== AccessScopeLevel.COMPANY && !user.userModules.byBranch.some((branch) => branch.branchUnitId === branchUnitId))
      throw new ForbiddenException('You do not have access to this branch.');
  }

  private async assertBranch(user: AuthUser, companyId: number, branchUnitId: number) {
    if (!Number.isSafeInteger(branchUnitId) || branchUnitId <= 0) throw new BadRequestException('Select a branch.');
    const branch = await this.core.findFirstCompanyUnit({ where: { id: branchUnitId, companyId, isActive: true }, select: { id: true } });
    if (!branch) throw new BadRequestException('Select an active company branch.');
    this.assertBranchAccess(user, branchUnitId);
  }
}
