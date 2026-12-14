import { CashVoucherService } from './cash-voucher.service';
import { DisbursementVoucherService } from '../disbursement-voucher/disbursement-voucher.service';

describe('Payment voucher line maintenance types', () => {
  const line = { accountId: '8', accountCode: '4001', lineNumber: 1 };
  const setup = (Service: typeof CashVoucherService | typeof DisbursementVoucherService, rows: { disbursement?: unknown; collection?: unknown }) => {
    const tx = {
      disbursementType: { findFirst: jest.fn().mockResolvedValue(rows.disbursement ?? null) },
      collectionType: { findFirst: jest.fn().mockResolvedValue(rows.collection ?? null) },
      serviceMaintenance: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const resolvePostingAccount = jest.fn().mockResolvedValue({ id: 8n, accountCode: '4001' });
    const service = Object.assign(Object.create(Service.prototype), { resolvePostingAccount }) as {
      resolveVoucherReferences: (...args: unknown[]) => Promise<{ details: Array<{ disbursementType: unknown }> }>;
    };
    return { tx, service };
  };

  it.each([CashVoucherService, DisbursementVoucherService])('%p accepts a collection type by name without linking it', async (Service) => {
    const { tx, service } = setup(Service, { collection: { id: 3n, name: 'Customer Deposits' } });
    const result = await service.resolveVoucherReferences(tx, 7, { details: [{ ...line, disbursementTypeSnapshot: 'Customer Deposits' }] });
    expect(result.details[0].disbursementType).toBeNull();
    expect(tx.collectionType.findFirst).toHaveBeenCalledWith({
      where: { companyId: 7, name: 'Customer Deposits', deletedAt: null, status: 'ACTIVE', revenueCoa: { accountCode: '4001' } },
    });
    expect(tx.serviceMaintenance.findFirst).not.toHaveBeenCalled();
  });

  it.each([CashVoucherService, DisbursementVoucherService])('%p links a disbursement type picked by id', async (Service) => {
    const disbursement = { id: 5n, name: 'Office Supplies' };
    const { tx, service } = setup(Service, { disbursement });
    const result = await service.resolveVoucherReferences(tx, 7, { details: [{ ...line, disbursementTypeId: '5' }] });
    expect(result.details[0].disbursementType).toBe(disbursement);
    expect(tx.disbursementType.findFirst.mock.calls[0][0].where).toMatchObject({ id: 5n, expenseCoa: { accountCode: '4001' } });
    expect(tx.collectionType.findFirst).not.toHaveBeenCalled();
  });

  it.each([CashVoucherService, DisbursementVoucherService])('%p rejects an unknown maintenance type', async (Service) => {
    const { tx, service } = setup(Service, {});
    await expect(service.resolveVoucherReferences(tx, 7, { details: [{ ...line, disbursementTypeSnapshot: 'Missing' }] })).rejects.toThrow(
      'maintenance type was not found',
    );
  });
});
