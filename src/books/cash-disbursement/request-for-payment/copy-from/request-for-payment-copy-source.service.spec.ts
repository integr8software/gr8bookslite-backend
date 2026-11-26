import { CashVoucherStatus, PaymentTypeClassification, Prisma, RequestForPaymentStatus } from '#gr8neo/prisma/books';
import type { CoreLookupService } from '../../../../core/access/core-lookup.service';
import type { BooksPrismaService } from '../../../../prisma/books-prisma.service';
import { getPaymentVoucherRequestForPaymentLines, RequestForPaymentCopySourceService } from './request-for-payment-copy-source.service';

type RequestRow = {
  id: bigint;
  companyId: number;
  transactionNo: string;
  status: RequestForPaymentStatus;
  allowPartialPayments: boolean;
  partyId: bigint | null;
  currencyCode: string;
  paymentType: { classification: PaymentTypeClassification } | null;
  details: Array<{ id: bigint; lineNumber: number; netPayableAmount: Prisma.Decimal }>;
};

function request(overrides: Partial<RequestRow> = {}): RequestRow {
  return {
    id: 12n,
    companyId: 7,
    transactionNo: 'RFP-0012',
    status: RequestForPaymentStatus.APPROVED,
    allowPartialPayments: false,
    partyId: 3n,
    currencyCode: 'PHP',
    paymentType: { classification: PaymentTypeClassification.CASH },
    details: [
      { id: 101n, lineNumber: 1, netPayableAmount: new Prisma.Decimal(600) },
      { id: 102n, lineNumber: 2, netPayableAmount: new Prisma.Decimal(400) },
    ],
    ...overrides,
  };
}

function cvAllocation(lineId: bigint, amount: number, status: CashVoucherStatus) {
  return { requestForPaymentDetailId: lineId, amountApplied: new Prisma.Decimal(amount), cashVoucherDetail: { voucher: { status } } };
}

function makeTx(rfp: RequestRow, options: { cv?: ReturnType<typeof cvAllocation>[]; pcv?: unknown[] } = {}) {
  const calls: string[] = [];
  const tx = {
    $executeRaw: jest.fn(async () => {
      calls.push('lock');
    }),
    requestForPaymentDetail: {
      findMany: jest.fn(async ({ where }: { where: { id: { in: bigint[] } } }) =>
        rfp.details.filter((detail) => where.id.in.includes(detail.id)).map((detail) => ({ id: detail.id, requestForPaymentId: rfp.id })),
      ),
    },
    requestForPayment: {
      findMany: jest.fn(async () => [rfp]),
      findFirst: jest.fn(async () => rfp),
      update: jest.fn(),
    },
    cashVoucherSourceAllocation: {
      findMany: jest.fn(async () => {
        calls.push('consumption');
        return options.cv ?? [];
      }),
    },
    disbursementVoucherSourceAllocation: { findMany: jest.fn(async () => []) },
    pettyCashVoucherDetail: { findMany: jest.fn(async () => options.pcv ?? []) },
  };
  return { tx, calls };
}

const service = new RequestForPaymentCopySourceService({ persistence: {} } as BooksPrismaService, {} as CoreLookupService);

describe('RequestForPaymentCopySourceService.validateLines', () => {
  it('accepts one Cash Voucher paying a cash request in full', async () => {
    const { tx, calls } = makeTx(request());
    await service.validateLines(tx as never, {
      companyId: 7,
      voucherType: 'CV',
      partyId: 3n,
      lines: [
        { requestForPaymentDetailId: 101n, amount: 600 },
        { requestForPaymentDetailId: 102n, amount: 400 },
      ],
    });
    // The lock is taken before any consumption is read.
    expect(calls.indexOf('lock')).toBeGreaterThanOrEqual(0);
    expect(calls.indexOf('lock')).toBeLessThan(calls.indexOf('consumption'));
  });

  it('rejects a Disbursement Voucher for a cash request without partial payments', async () => {
    const { tx } = makeTx(request());
    await expect(
      service.validateLines(tx as never, { companyId: 7, voucherType: 'DV', lines: [{ requestForPaymentDetailId: 101n, amount: 600 }] }),
    ).rejects.toThrow('RFP-0012 is paid by Cash Voucher, not Disbursement Voucher');
  });

  it('allows a Petty Cash Voucher whatever the voucher-type rule says', async () => {
    const { tx } = makeTx(request({ paymentType: { classification: PaymentTypeClassification.CHECK }, allowPartialPayments: true }));
    await expect(
      service.validateLines(tx as never, { companyId: 7, voucherType: 'PCV', lines: [{ requestForPaymentDetailId: 101n, amount: 100 }] }),
    ).resolves.toBeUndefined();
  });

  it('rejects a part payment when Allow Partial Payments is off', async () => {
    const { tx } = makeTx(request());
    await expect(
      service.validateLines(tx as never, { companyId: 7, voucherType: 'CV', lines: [{ requestForPaymentDetailId: 101n, amount: 600 }] }),
    ).rejects.toThrow('must be paid in full by one voucher');
  });

  it('rejects any second voucher when Allow Partial Payments is off', async () => {
    const { tx } = makeTx(request(), { cv: [cvAllocation(101n, 1, CashVoucherStatus.DRAFT)] });
    await expect(
      service.validateLines(tx as never, {
        companyId: 7,
        voucherType: 'CV',
        lines: [
          { requestForPaymentDetailId: 101n, amount: 599 },
          { requestForPaymentDetailId: 102n, amount: 400 },
        ],
      }),
    ).rejects.toThrow('must be paid in full by one voucher');
  });

  it('subtracts reservations by other vouchers and rejects an amount above the line balance', async () => {
    const { tx } = makeTx(request({ allowPartialPayments: true }), {
      cv: [cvAllocation(101n, 250, CashVoucherStatus.FOR_APPROVAL)],
      pcv: [{ requestForPaymentDetailId: 101n, netPayableAmount: new Prisma.Decimal(100), pettyCashVoucher: { status: 'SAVED' } }],
    });
    // 600 - 250 (CV) - 100 (PCV) = 250 left on line 1.
    await expect(
      service.validateLines(tx as never, { companyId: 7, voucherType: 'DV', lines: [{ requestForPaymentDetailId: 101n, amount: 251 }] }),
    ).rejects.toThrow('Request for Payment RFP-0012 line 1 (250.00 left)');
    await expect(
      service.validateLines(tx as never, { companyId: 7, voucherType: 'DV', lines: [{ requestForPaymentDetailId: 101n, amount: 250 }] }),
    ).resolves.toBeUndefined();
  });

  it('leaves out the voucher being edited and only counts reserving statuses', async () => {
    const { tx } = makeTx(request({ allowPartialPayments: true }));
    await service.validateLines(tx as never, {
      companyId: 7,
      voucherType: 'CV',
      currentTargetId: 55n,
      lines: [{ requestForPaymentDetailId: 101n, amount: 10 }],
    });
    const where = (tx.cashVoucherSourceAllocation.findMany.mock.calls[0] as unknown as [{ where: { cashVoucherDetail: { voucher: unknown } } }])[0].where;
    expect(where.cashVoucherDetail.voucher).toEqual(
      expect.objectContaining({
        id: { not: 55n },
        status: { in: expect.not.arrayContaining([CashVoucherStatus.CANCELLED, CashVoucherStatus.DISAPPROVED]) },
      }),
    );
  });

  it('rejects a request that is not approved', async () => {
    const { tx } = makeTx(request({ status: RequestForPaymentStatus.FOR_APPROVAL, allowPartialPayments: true }));
    await expect(
      service.validateLines(tx as never, { companyId: 7, voucherType: 'CV', lines: [{ requestForPaymentDetailId: 101n, amount: 10 }] }),
    ).rejects.toThrow('must be Approved before it can be paid');
  });
});

describe('RequestForPaymentCopySourceService.syncRequestForPaymentStatus', () => {
  it('closes a request that posted vouchers pay in full', async () => {
    const { tx } = makeTx(request(), { cv: [cvAllocation(101n, 600, CashVoucherStatus.POSTED), cvAllocation(102n, 400, CashVoucherStatus.POSTED)] });
    await service.syncRequestForPaymentStatus(tx as never, 12n);
    expect(tx.requestForPayment.update).toHaveBeenCalledWith({ where: { id: 12n }, data: { status: RequestForPaymentStatus.CLOSED } });
  });

  it('keeps a request open while a draft voucher only reserves it', async () => {
    const { tx } = makeTx(request(), { cv: [cvAllocation(101n, 600, CashVoucherStatus.DRAFT), cvAllocation(102n, 400, CashVoucherStatus.DRAFT)] });
    await service.syncRequestForPaymentStatus(tx as never, 12n);
    expect(tx.requestForPayment.update).not.toHaveBeenCalled();
  });

  it('reopens a closed request when its voucher is cancelled', async () => {
    // A cancelled voucher no longer matches the reserving statuses, so nothing is consumed.
    const { tx } = makeTx(request({ status: RequestForPaymentStatus.CLOSED }), { cv: [] });
    await service.syncRequestForPaymentStatus(tx as never, 12n);
    expect(tx.requestForPayment.update).toHaveBeenCalledWith({ where: { id: 12n }, data: { status: RequestForPaymentStatus.APPROVED } });
  });
});

describe('getPaymentVoucherRequestForPaymentLines', () => {
  it('reads RFP-DETAIL references and prefers the net payable amount', () => {
    expect(
      getPaymentVoucherRequestForPaymentLines([
        { referenceId: 'RFP-DETAIL:101', netPayableAmount: 540, debit: 600 },
        { referenceId: '88', debit: 100 },
        { referenceId: 'RFP-DETAIL:102', debit: 0 },
      ]),
    ).toEqual([{ requestForPaymentDetailId: 101n, amount: 540, lineNumber: 1 }]);
  });
});
