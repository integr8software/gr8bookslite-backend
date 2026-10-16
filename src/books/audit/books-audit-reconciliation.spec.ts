import { booksAuditReconciliationPlan } from '../../../scripts/books/reconcile-books-audit';
import { BooksAuditTransactionService } from './books-audit-transaction.service';

const args = ['--company-id', '11', '--module-code', 'APV'];
const local = { APP_ENV: 'local', POSTGRES_URL: 'postgresql://user:encoded%40secret@localhost:5432' };

describe('Books audit operator reconciliation', () => {
  it('defaults to bounded inspection and requires explicit scope', () => {
    expect(booksAuditReconciliationPlan(args, local)).toEqual({ scope: { companyId: 11, moduleCode: 'APV', limit: 100 }, apply: false });
    for (const invalid of [[], [...args, '--limit', '1001'], [...args, '--unknown'], [...args, '--apply', '--apply']]) {
      expect(() => booksAuditReconciliationPlan(invalid, local)).toThrow();
    }
  });
  it('requires apply confirmation and rejects unsafe database hosts', () => {
    expect(() => booksAuditReconciliationPlan([...args, '--apply'], local)).toThrow('CONFIRM_BOOKS');
    expect(booksAuditReconciliationPlan([...args, '--apply'], { ...local, CONFIRM_BOOKS_AUDIT_RECONCILIATION: 'true' }).apply).toBe(true);
    expect(() => booksAuditReconciliationPlan(args, { ...local, POSTGRES_URL: 'postgresql://user:secret@remote:5432' })).toThrow('not allowed');
  });
  it('requires both database allowlists and extra production confirmation', () => {
    const production = {
      ...local,
      APP_ENV: 'production',
      DATABASE_GUARD_HOSTS: 'localhost',
      DATABASE_GUARD_NAME: 'gr8neo_books',
      CONFIRM_BOOKS_AUDIT_RECONCILIATION: 'true',
    };
    expect(() => booksAuditReconciliationPlan(args, production)).toThrow('not allowed');
    const both = { ...production, DATABASE_GUARD_NAME: 'gr8neo_books,gr8neo_core' };
    expect(booksAuditReconciliationPlan(args, both).apply).toBe(false);
    expect(() => booksAuditReconciliationPlan([...args, '--apply'], both)).toThrow('CONFIRM_PRODUCTION');
    expect(booksAuditReconciliationPlan([...args, '--apply'], { ...both, CONFIRM_PRODUCTION_BOOKS_AUDIT_RECONCILIATION: 'true' }).apply).toBe(true);
  });
  function fixture() {
    const stored = {
      id: 'event',
      companyId: 11,
      actorUserId: 7,
      moduleCode: 'APV',
      entityType: 'Voucher',
      entityId: '19',
      action: 'POST',
      metadata: {},
      createdAt: new Date(),
      deliveredAt: null,
    };
    const outbox = { findMany: jest.fn().mockResolvedValue([stored]), update: jest.fn().mockResolvedValue({}) };
    const delivery = { deliver: jest.fn().mockResolvedValue(1n) };
    return { service: new BooksAuditTransactionService({ client: { booksAuditOutbox: outbox } } as never, delivery as never), outbox, delivery, stored };
  }
  it('inspection never delivers or acknowledges and omits sensitive metadata', async () => {
    const { service, delivery, outbox } = fixture();
    const events = await service.reconcilePending({ companyId: 11, moduleCode: 'APV', limit: 10 }, false);
    expect(events[0]).not.toHaveProperty('metadata');
    expect(outbox.findMany).toHaveBeenCalledWith({
      where: { companyId: 11, moduleCode: 'APV', deliveredAt: null },
      orderBy: [{ createdAt: 'asc' }, { sequence: 'asc' }],
      take: 10,
    });
    expect(delivery.deliver).not.toHaveBeenCalled();
    expect(outbox.update).not.toHaveBeenCalled();
  });
  it('apply reuses stored actors and leaves failures pending for explicit retry', async () => {
    const { service, delivery, outbox, stored } = fixture();
    delivery.deliver.mockRejectedValueOnce(new Error('Core unavailable'));
    const scope = { companyId: 11, moduleCode: 'APV', limit: 10 };
    await expect(service.reconcilePending(scope, true)).rejects.toThrow('Core unavailable');
    expect(outbox.update).not.toHaveBeenCalled();
    await service.reconcilePending(scope, true);
    expect(delivery.deliver).toHaveBeenLastCalledWith(stored);
    expect(outbox.update).toHaveBeenCalledTimes(1);
  });
});
