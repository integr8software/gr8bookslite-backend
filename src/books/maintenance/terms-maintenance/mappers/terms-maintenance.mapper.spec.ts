import type { Term } from '#gr8neo/prisma/books';
import { mapTerm } from './terms-maintenance.mapper';

describe('terms-maintenance.mapper', () => {
  const baseTerm = {
    id: 14n,
    name: 'Annual - fixed deposit',
    termType: 'CREDIT',
    description: null,
    dateMode: 'YEAR',
    period: 1,
    downpayment: 1250.5,
    downpaymentType: 'AMOUNT',
    status: 'ACTIVE',
    createdByUserId: 22,
    createdAt: new Date('2026-09-01T00:00:00.000Z'),
    updatedByUserId: 22,
    updatedAt: new Date('2026-09-02T00:00:00.000Z'),
  } as unknown as Term;

  it('maps exact-amount downpayments and user audit names for the API response', () => {
    const result = mapTerm(baseTerm, new Map([[22, 'Alex User']]));

    expect(result).toMatchObject({
      id: '14',
      downpayment: 1250.5,
      downpaymentType: 'AMOUNT',
      createdBy: 'Alex User',
      updatedBy: 'Alex User',
    });
  });

  it('defaults unknown legacy downpayment types to percentage', () => {
    const result = mapTerm({ ...baseTerm, downpaymentType: undefined } as unknown as Term, new Map());

    expect(result.downpaymentType).toBe('PERCENTAGE');
  });
});
