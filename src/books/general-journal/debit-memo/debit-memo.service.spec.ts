import { booksPersistence } from '../../../../test/helpers/books-persistence';
import { DebitMemoStatus, Prisma } from '@prisma/client';
import { CompanyCurrencyService } from '../../../common/currency/company-currency.service';

import { DebitMemoService } from './debit-memo.service';
import { DebitMemoAccountingService } from './services/debit-memo-accounting.service';

type DebitMemoServiceInternals = {
  getJournalEntryStatus: (status: DebitMemoStatus) => string;
  resolveNextJournalEntryNo: (tx: Prisma.TransactionClient, companyId: number) => Promise<bigint>;
};

describe('DebitMemoService', () => {
  const service = new DebitMemoService(
    ...booksPersistence({}),
    {} as CompanyCurrencyService,
    {} as DebitMemoAccountingService,
    {} as never,
  ) as unknown as DebitMemoServiceInternals;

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
