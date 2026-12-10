import { BadRequestException } from '@nestjs/common';
import { resolveReceiptServiceInvoiceId } from './receipt-source-link.util';

describe('resolveReceiptServiceInvoiceId', () => {
  const txWith = (invoice: { id: bigint } | null) => {
    const findFirst = jest.fn().mockResolvedValue(invoice);
    return { tx: { serviceInvoice: { findFirst } } as never, findFirst };
  };

  it.each([undefined, null, '', '   '])('returns null without a lookup when no invoice is copied (%p)', async (serviceInvoiceId) => {
    const { tx, findFirst } = txWith(null);
    await expect(resolveReceiptServiceInvoiceId(tx, 7, serviceInvoiceId)).resolves.toBeNull();
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('looks the invoice up in the same company and returns its id', async () => {
    const { tx, findFirst } = txWith({ id: 12n });
    await expect(resolveReceiptServiceInvoiceId(tx, 7, '12')).resolves.toBe(12n);
    expect(findFirst).toHaveBeenCalledWith({ where: { companyId: 7, id: 12n, deletedAt: null }, select: { id: true } });
  });

  it('refuses an invoice that is missing, deleted or in another company', async () => {
    const { tx } = txWith(null);
    await expect(resolveReceiptServiceInvoiceId(tx, 7, '12')).rejects.toThrow(new BadRequestException('The copied Service Invoice was not found.'));
  });

  it('refuses an id that is not a positive integer', async () => {
    const { tx, findFirst } = txWith(null);
    await expect(resolveReceiptServiceInvoiceId(tx, 7, 'abc')).rejects.toBeInstanceOf(BadRequestException);
    expect(findFirst).not.toHaveBeenCalled();
  });
});
