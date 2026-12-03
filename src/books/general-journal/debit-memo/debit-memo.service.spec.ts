import { BadRequestException } from '@nestjs/common';
import { booksPersistence } from '../../../../test/helpers/books-persistence';
import { DebitMemoStatus, Prisma } from '#gr8neo/prisma/books';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';

import { DebitMemoService } from './debit-memo.service';
import { DebitMemoAccountingService } from './services/debit-memo-accounting.service';

type DebitMemoServiceInternals = {
  assertStatusTransition: (currentStatus: DebitMemoStatus, targetStatus: DebitMemoStatus) => void;
  getJournalEntryStatus: (status: DebitMemoStatus) => string;
  resolveNextJournalEntryNo: (tx: Prisma.TransactionClient, companyId: number) => Promise<bigint>;
};

describe('DebitMemoService', () => {
  const service = new DebitMemoService(
    ...booksPersistence({}),
    {} as CompanyCurrencyService,
    {} as DebitMemoAccountingService,
  ) as unknown as DebitMemoServiceInternals;

  describe('assertStatusTransition', () => {
    it('rejects any change from Posted so a posted memo is never un-posted without a reversal', () => {
      for (const target of [DebitMemoStatus.DRAFT, DebitMemoStatus.FOR_APPROVAL, DebitMemoStatus.DISAPPROVED, DebitMemoStatus.CANCELLED]) {
        expect(() => service.assertStatusTransition(DebitMemoStatus.POSTED, target)).toThrow(BadRequestException);
      }
    });

    it('allows the approval and cancellation flow before posting', () => {
      expect(() => service.assertStatusTransition(DebitMemoStatus.FOR_APPROVAL, DebitMemoStatus.POSTED)).not.toThrow();
      expect(() => service.assertStatusTransition(DebitMemoStatus.FOR_APPROVAL, DebitMemoStatus.DISAPPROVED)).not.toThrow();
      expect(() => service.assertStatusTransition(DebitMemoStatus.FOR_APPROVAL, DebitMemoStatus.CANCELLED)).not.toThrow();
      expect(() => service.assertStatusTransition(DebitMemoStatus.CANCELLED, DebitMemoStatus.DRAFT)).not.toThrow();
      expect(() => service.assertStatusTransition(DebitMemoStatus.CANCELLED, DebitMemoStatus.FOR_APPROVAL)).toThrow(BadRequestException);
      expect(() => service.assertStatusTransition(DebitMemoStatus.DRAFT, DebitMemoStatus.POSTED)).toThrow(BadRequestException);
    });
  });

  describe('getJournalEntryStatus', () => {
    it('maps debit memo status to corresponding journal entry status string', () => {
      expect(service.getJournalEntryStatus(DebitMemoStatus.POSTED)).toBe('Posted');
      expect(service.getJournalEntryStatus(DebitMemoStatus.CANCELLED)).toBe('Cancelled');
      expect(service.getJournalEntryStatus(DebitMemoStatus.DISAPPROVED)).toBe('Disapproved');
      expect(service.getJournalEntryStatus(DebitMemoStatus.DRAFT)).toBe('Draft');
      expect(service.getJournalEntryStatus(DebitMemoStatus.FOR_APPROVAL)).toBe('Draft');
    });
  });

  describe('resolveNextJournalEntryNo', () => {
    it('locks journal-number allocation and returns the next journal entry number', async () => {
      const executeRaw = jest.fn<Promise<number>, unknown[]>().mockResolvedValue(1);
      const aggregate = jest.fn<Promise<{ _max: { jeno: bigint | null } }>, [args: unknown]>().mockResolvedValue({ _max: { jeno: 60n } });
      const transaction = {
        $executeRaw: executeRaw,
        journalEntryHeader: { aggregate },
      } as unknown as Prisma.TransactionClient;

      const result = await service.resolveNextJournalEntryNo(transaction, 5);

      expect(result).toBe(61n);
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
