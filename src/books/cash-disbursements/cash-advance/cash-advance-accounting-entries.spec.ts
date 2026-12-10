import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '#gr8neo/prisma/books';
import { AccessScopeLevel } from '#gr8neo/prisma/core';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { AppRole } from '../../../common/enums/app-role.enum';
import { BooksPrismaService } from '../../../prisma/books-prisma.service';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { CashAdvanceSettingsService } from './settings/cash-advance-settings.service';
import { CashAdvanceSettlementService } from './cash-advance-settlement.service';

const user = {
  id: 2,
  companyId: 7,
  role: AppRole.USER,
  permissions: ['CA:view', 'CV:view', 'DV:view', 'JV:view', 'AR:view', 'CR:view', 'OR:view'],
} as AuthUser;
const voucher = (id = 31n, status = 'POSTED') => ({
  id,
  transactionNo: `DV${id}`,
  documentDate: new Date('2026-11-01'),
  status,
  currencyCode: 'PHP',
  details: [],
});
const settlementFk = (type: string, id: bigint) =>
  ({
    CV: { cashVoucherId: id },
    DV: { disbursementVoucherId: id },
    OR: { officialReceiptId: id },
    AR: { acknowledgementReceiptId: id },
    CR: { collectionReceiptId: id },
  })[type]!;
const link = (type = 'DV', purpose = 'ADVANCE_RELEASE', id = 31n) => ({ ...settlementFk(type, id), purpose });
const header = (type = 'DV', id = 31n, debit = '8000.00', credit = debit) => ({
  referenceType: type,
  referenceId: id,
  status: 'Posted',
  currencyCode: 'PHP',
  details: [
    {
      id: 1n,
      lineNumber: 1,
      accountCodeSnapshot: '1010103004',
      accountTitleSnapshot: 'Advances to Employees',
      particulars: 'CA Release – CA000005',
      debit: new Prisma.Decimal(debit),
      credit: new Prisma.Decimal(0),
    },
    {
      id: 2n,
      lineNumber: 2,
      accountCodeSnapshot: '1020001001',
      accountTitleSnapshot: 'Cash in Bank – BDO (Makati)',
      particulars: 'CA Release – CA000005',
      debit: new Prisma.Decimal(0),
      credit: new Prisma.Decimal(credit),
    },
  ],
});

function setup() {
  const prisma = {
    cashAdvance: { findFirst: jest.fn().mockResolvedValue({ id: 19n, branchUnitId: 4, currencyCode: 'PHP' }) },
    cashAdvanceSettlementDocument: { findMany: jest.fn().mockResolvedValue([link()]) },
    cashVoucher: { findMany: jest.fn().mockResolvedValue([]) },
    disbursementVoucher: { findMany: jest.fn().mockResolvedValue([voucher()]) },
    acknowledgementReceipt: { findMany: jest.fn().mockResolvedValue([]) },
    collectionReceipt: { findMany: jest.fn().mockResolvedValue([]) },
    officialReceipt: { findMany: jest.fn().mockResolvedValue([]) },
    journalVoucher: { findMany: jest.fn().mockResolvedValue([]) },
    journalEntryHeader: { findMany: jest.fn().mockResolvedValue([header()]) },
  };
  const core = { assertCompanyAccess: jest.fn().mockResolvedValue(undefined) };
  const service = new CashAdvanceSettlementService(
    { persistence: prisma } as unknown as BooksPrismaService,
    core as unknown as CoreLookupService,
    {} as CashAdvanceSettingsService,
  );
  return { service, prisma, core };
}

describe('Cash Advance linked accounting entries', () => {
  it('reads saved snapshots and the complete balanced 8,000 release without rebuilding entries', async () => {
    const { service, prisma } = setup();
    const { documents } = await service.accountingEntries(user, '19');
    expect(documents).toHaveLength(1);
    expect(documents[0]).toMatchObject({
      key: 'DV:31',
      availability: 'AVAILABLE',
      journal: { totalDebit: '8000.00', totalCredit: '8000.00', variance: '0.00' },
    });
    expect(documents[0].journal?.rows[1]).toMatchObject({
      accountTitle: 'Cash in Bank – BDO (Makati)',
      credit: '8000.00',
      particulars: 'CA Release – CA000005',
    });
    expect(prisma.journalEntryHeader.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          companyId: 7,
          branchUnitId: 4,
          status: 'Posted',
          OR: [{ referenceType: 'DV', referenceId: 31n }],
        },
      }),
    );
    expect(prisma.disbursementVoucher.findMany.mock.calls[0][0].where).toMatchObject({ companyId: 7, branchUnitId: 4, deletedAt: null });
  });

  it('includes releases discovered through allocations, deduplicates links, and orders document groups', async () => {
    const { service, prisma } = setup();
    prisma.disbursementVoucher.findMany.mockResolvedValue([voucher(32n, 'DRAFT'), voucher()]);
    prisma.cashAdvanceSettlementDocument.findMany.mockResolvedValue([link(), link(), link('CV', 'REIMBURSEMENT', 40n), link('AR', 'REFUND', 50n)]);
    prisma.cashVoucher.findMany.mockResolvedValue([voucher(40n)]);
    prisma.acknowledgementReceipt.findMany.mockResolvedValue([voucher(50n)]);
    prisma.journalVoucher.findMany.mockResolvedValue([{ ...voucher(60n), cvId: null, dvId: 31n, details: [] }]);
    prisma.journalEntryHeader.findMany.mockResolvedValue([header(), header('JV', 60n), header('CV', 40n), header('AR', 50n)]);
    const { documents } = await service.accountingEntries(user, '19');
    expect(documents.map((document) => document.key)).toEqual(['DV:31', 'DV:32', 'JV:60', 'CV:40', 'AR:50']);
    expect(documents.map((document) => document.purpose)).toEqual(['ADVANCE_RELEASE', 'ADVANCE_RELEASE', 'LIQUIDATION', 'REIMBURSEMENT', 'REFUND']);
    expect(documents[1]).toMatchObject({ availability: 'UNPOSTED', journal: null });
  });

  it.each(['AR', 'CR', 'OR'])('includes %s refund journals', async (type) => {
    const { service, prisma } = setup();
    prisma.cashAdvanceSettlementDocument.findMany.mockResolvedValue([link(type, 'REFUND')]);
    prisma.disbursementVoucher.findMany.mockResolvedValue([]);
    const delegate = type === 'AR' ? prisma.acknowledgementReceipt : type === 'CR' ? prisma.collectionReceipt : prisma.officialReceipt;
    delegate.findMany.mockResolvedValue([voucher()]);
    prisma.journalEntryHeader.findMany.mockResolvedValue([header(type)]);
    expect((await service.accountingEntries(user, '19')).documents[0]).toMatchObject({ purpose: 'REFUND', availability: 'AVAILABLE' });
  });

  it.each(['DRAFT', 'FOR_APPROVAL', 'CANCELLED', 'DISAPPROVED'])('does not return journal rows for a %s document', async (status) => {
    const { service, prisma } = setup();
    prisma.disbursementVoucher.findMany.mockResolvedValue([voucher(31n, status)]);
    expect((await service.accountingEntries(user, '19')).documents[0]).toMatchObject({ availability: 'UNPOSTED', journal: null });
    expect(prisma.journalEntryHeader.findMany).not.toHaveBeenCalled();
  });

  it('marks a missing posted journal and an unavailable linked document explicitly', async () => {
    const { service, prisma } = setup();
    prisma.cashAdvanceSettlementDocument.findMany.mockResolvedValue([link(), link('CV', 'REIMBURSEMENT', 40n)]);
    prisma.journalEntryHeader.findMany.mockResolvedValue([]);
    expect((await service.accountingEntries(user, '19')).documents.map((document) => document.availability)).toEqual(['MISSING_JOURNAL', 'MISSING_DOCUMENT']);
  });

  it('retains the full shared-voucher journal and marks related liquidations', async () => {
    const { service, prisma } = setup();
    prisma.disbursementVoucher.findMany.mockResolvedValue([{ ...voucher(), details: [{ cashAdvanceId: 20n }] }]);
    prisma.journalVoucher.findMany.mockResolvedValue([{ ...voucher(60n), cvId: null, dvId: 31n, details: [] }]);
    prisma.journalEntryHeader.findMany.mockResolvedValue([header(), header('JV', 60n)]);
    const { documents } = await service.accountingEntries(user, '19');
    expect(documents.every((document) => document.sharedVoucher)).toBe(true);
    expect(documents[0].journal?.rows).toHaveLength(2);
    expect(documents[0].journal?.totalDebit).toBe('8000.00');
  });

  it('preserves currency and calculates decimal totals and imbalance from stored rows', async () => {
    const { service, prisma } = setup();
    prisma.journalEntryHeader.findMany.mockResolvedValue([{ ...header('DV', 31n, '0.30', '0.29'), currencyCode: 'USD' }]);
    expect((await service.accountingEntries(user, '19')).documents[0].journal).toMatchObject({
      currencyCode: 'USD',
      totalDebit: '0.30',
      totalCredit: '0.29',
      variance: '0.01',
    });
  });

  it('does not query or return a source journal without its module View permission', async () => {
    const { service, prisma } = setup();
    expect((await service.accountingEntries({ ...user, permissions: ['CA:view'] }, '19')).documents[0]).toMatchObject({
      availability: 'FORBIDDEN',
      journal: null,
    });
    expect(prisma.journalEntryHeader.findMany).not.toHaveBeenCalled();
  });

  it('enforces CA View, company access, branch membership, and record existence before discovery', async () => {
    const { service, prisma, core } = setup();
    await expect(service.accountingEntries({ ...user, permissions: ['DV:view'] }, '19')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.accountingEntries({ ...user, accessScope: AccessScopeLevel.BRANCH, userModules: { byBranch: [] } } as unknown as AuthUser, '19'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    core.assertCompanyAccess.mockRejectedValueOnce(new ForbiddenException());
    await expect(service.accountingEntries(user, '19')).rejects.toBeInstanceOf(ForbiddenException);
    prisma.cashAdvance.findFirst.mockResolvedValueOnce(null);
    await expect(service.accountingEntries(user, '19')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.cashAdvanceSettlementDocument.findMany).not.toHaveBeenCalled();
  });
});
