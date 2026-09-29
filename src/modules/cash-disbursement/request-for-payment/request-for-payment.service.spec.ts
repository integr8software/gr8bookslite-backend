import { BadRequestException } from '@nestjs/common';
import { Prisma, RequestForPaymentStatus } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { RequestForPaymentService } from './request-for-payment.service';

type RequestForPaymentServiceInternals = {
  calculateAmount: (details: Array<{ amount?: number }>) => number;
  assertReady: (record: {
    partyCodeSnapshot: string;
    partyNameSnapshot: string;
    paymentTypeNameSnapshot: string | null;
    documentDate: Date;
    dateNeeded: Date;
    amount: Prisma.Decimal;
    status: RequestForPaymentStatus;
    details: Array<{ amount: Prisma.Decimal; particulars: string | null }>;
  }) => void;
};

describe('RequestForPaymentService', () => {
  const service = new RequestForPaymentService({} as PrismaService) as unknown as RequestForPaymentServiceInternals;

  it('calculates the header amount from its request details', () => {
    expect(service.calculateAmount([{ amount: 1250 }, { amount: 3750 }, {}])).toBe(5000);
  });

  it('accepts a complete request and rejects an empty submitted request', () => {
    expect(() =>
      service.assertReady({
        partyCodeSnapshot: 'SUP-001',
        partyNameSnapshot: 'Acme Supplies',
        paymentTypeNameSnapshot: 'Check Payment',
        documentDate: new Date('2026-09-14'),
        dateNeeded: new Date('2026-09-21'),
        amount: new Prisma.Decimal(5000),
        status: RequestForPaymentStatus.FOR_APPROVAL,
        details: [{ amount: new Prisma.Decimal(5000), particulars: 'Office equipment' }],
      }),
    ).not.toThrow();

    expect(() =>
      service.assertReady({
        partyCodeSnapshot: '',
        partyNameSnapshot: '',
        paymentTypeNameSnapshot: null,
        documentDate: new Date('2026-09-14'),
        dateNeeded: new Date('2026-09-21'),
        amount: new Prisma.Decimal(0),
        status: RequestForPaymentStatus.FOR_APPROVAL,
        details: [],
      }),
    ).toThrow(BadRequestException);
  });
});
