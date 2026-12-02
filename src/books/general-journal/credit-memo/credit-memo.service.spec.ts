import { BadRequestException } from '@nestjs/common';
import { booksPersistence } from '../../../../test/helpers/books-persistence';
import { CreditMemoStatus, Prisma } from '#gr8neo/prisma/books';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';

import { CreditMemoService } from './credit-memo.service';
import { CreditMemoAccountingService } from './services/credit-memo-accounting.service';

type CreditMemoServiceInternals = {
  assertStatusTransition: (currentStatus: CreditMemoStatus, targetStatus: CreditMemoStatus) => void;
  getJournalEntryStatus: (status: CreditMemoStatus) => string;
  resolveNextJournalEntryNo: (tx: Prisma.TransactionClient, companyId: number) => Promise<bigint>;
};

describe('CreditMemoService', () => {
  const service = new CreditMemoService(
    ...booksPersistence({}),
    {} as CompanyCurrencyService,
    {} as CreditMemoAccountingService,
  ) as unknown as CreditMemoServiceInternals;

  describe('assertStatusTransition', () => {
    it('rejects any change from Posted so a posted memo is never un-posted without a reversal', () => {
      for (const target of [CreditMemoStatus.DRAFT, CreditMemoStatus.FOR_APPROVAL, CreditMemoStatus.DISAPPROVED, CreditMemoStatus.CANCELLED]) {
        expect(() => service.assertStatusTransition(CreditMemoStatus.POSTED, target)).toThrow(BadRequestException);
      }
    });

    it('allows the approval and cancellation flow before posting', () => {
      expect(() => service.assertStatusTransition(CreditMemoStatus.FOR_APPROVAL, CreditMemoStatus.POSTED)).not.toThrow();
      expect(() => service.assertStatusTransition(CreditMemoStatus.FOR_APPROVAL, CreditMemoStatus.DISAPPROVED)).not.toThrow();
      expect(() => service.assertStatusTransition(CreditMemoStatus.FOR_APPROVAL, CreditMemoStatus.CANCELLED)).not.toThrow();
      expect(() => service.assertStatusTransition(CreditMemoStatus.CANCELLED, CreditMemoStatus.DRAFT)).not.toThrow();
      expect(() => service.assertStatusTransition(CreditMemoStatus.CANCELLED, CreditMemoStatus.FOR_APPROVAL)).toThrow(BadRequestException);
      expect(() => service.assertStatusTransition(CreditMemoStatus.DRAFT, CreditMemoStatus.POSTED)).toThrow(BadRequestException);
    });
  });

  describe('getJournalEntryStatus', () => {
    it('maps credit memo status to corresponding journal entry status string', () => {
      expect(service.getJournalEntryStatus(CreditMemoStatus.POSTED)).toBe('Posted');
      expect(service.getJournalEntryStatus(CreditMemoStatus.CANCELLED)).toBe('Cancelled');
      expect(service.getJournalEntryStatus(CreditMemoStatus.DISAPPROVED)).toBe('Disapproved');
      expect(service.getJournalEntryStatus(CreditMemoStatus.DRAFT)).toBe('Draft');
      expect(service.getJournalEntryStatus(CreditMemoStatus.FOR_APPROVAL)).toBe('Draft');
    });
  });

  describe('resolveNextJournalEntryNo', () => {
    it('locks journal-number allocation and returns the next journal entry number', async () => {
      const executeRaw = jest.fn<Promise<number>, unknown[]>().mockResolvedValue(1);
      const aggregate = jest.fn<Promise<{ _max: { jeno: bigint | null } }>, [args: unknown]>().mockResolvedValue({ _max: { jeno: 50n } });
      const transaction = {
        $executeRaw: executeRaw,
        journalEntryHeader: { aggregate },
      } as unknown as Prisma.TransactionClient;

      const result = await service.resolveNextJournalEntryNo(transaction, 5);

      expect(result).toBe(51n);
      expect(executeRaw).toHaveBeenCalledTimes(1);
      expect(aggregate).toHaveBeenCalledWith({
        where: { companyId: 5 },
        _max: { jeno: true },
      });
      expect(executeRaw.mock.invocationCallOrder[0]).toBeLessThan(aggregate.mock.invocationCallOrder[0]);
    });

    it('defaults to 1n when there are no existing journal entries', async () => {
      const executeRaw = jest.fn<Promise<number>, unknown[]>().mockResolvedValue(1);
      const aggregate = jest.fn<Promise<{ _max: { jeno: bigint | null } }>, [args: unknown]>().mockResolvedValue({ _max: { jeno: null } });
      const transaction = {
        $executeRaw: executeRaw,
        journalEntryHeader: { aggregate },
      } as unknown as Prisma.TransactionClient;

      const result = await service.resolveNextJournalEntryNo(transaction, 5);

      expect(result).toBe(1n);
    });
  });
});
