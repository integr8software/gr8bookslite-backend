import { booksPersistence } from '../../../../test/helpers/books-persistence';
import { PurchaseJournalService } from './purchase-journal.service';

type Account = { id: bigint; accountCode: string; accountTitle: string; isPostingAccount: boolean; deletedAt: Date | null; status: string };
type AccountWhere = { accountCode: { in: string[] }; isPostingAccount?: boolean; deletedAt?: null; status?: string };

const account = (overrides: Partial<Account> = {}): Account => ({
  id: 1n,
  accountCode: '5010101001',
  accountTitle: 'Office Supplies',
  isPostingAccount: true,
  deletedAt: null,
  status: 'ACTIVE',
  ...overrides,
});

// Filters like the database would, so the test checks the where clause the service sends.
function createService(accounts: Account[]) {
  const tx = {
    chartAccount: {
      findMany: jest.fn(({ where }: { where: AccountWhere }) =>
        Promise.resolve(
          accounts.filter(
            (row) =>
              where.accountCode.in.includes(row.accountCode) &&
              (where.isPostingAccount === undefined || row.isPostingAccount === where.isPostingAccount) &&
              (where.deletedAt === undefined || row.deletedAt === null) &&
              (where.status === undefined || row.status === where.status),
          ),
        ),
      ),
    },
    party: { findMany: jest.fn().mockResolvedValue([]) },
    responsibilityCenter: { findMany: jest.fn().mockResolvedValue([]) },
  };
  const service = new PurchaseJournalService(...booksPersistence(tx));
  const buildDetailData = (lines: Array<{ accountCode: string; debit?: number; credit?: number }>) =>
    (service as unknown as { buildDetailData: (client: unknown, companyId: number, rows: unknown[]) => Promise<Array<{ accountId: bigint }>> }).buildDetailData(
      tx,
      11,
      lines,
    );
  return { buildDetailData };
}

describe('PurchaseJournalService entry line accounts', () => {
  it('uses an active posting account', async () => {
    const { buildDetailData } = createService([account()]);

    await expect(buildDetailData([{ accountCode: ' 5010101001 ', debit: 100 }])).resolves.toEqual([expect.objectContaining({ accountId: 1n })]);
  });

  // Inactive accounts are no longer soft-deleted, so deletedAt alone does not exclude them.
  it('rejects an inactive account that has no deletedAt', async () => {
    const { buildDetailData } = createService([account({ status: 'INACTIVE' })]);

    await expect(buildDetailData([{ accountCode: '5010101001', debit: 100 }])).rejects.toThrow(
      'Entry line 1: account 5010101001 was not found or is not a posting account.',
    );
  });

  it('rejects a non-posting account', async () => {
    const { buildDetailData } = createService([account({ isPostingAccount: false })]);

    await expect(buildDetailData([{ accountCode: '5010101001', credit: 100 }])).rejects.toThrow('Entry line 1');
  });
});
