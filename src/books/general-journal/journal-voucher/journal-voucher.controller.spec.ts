import 'reflect-metadata';
import { PATH_METADATA } from '@nestjs/common/constants';
import { JournalVoucherController } from './journal-voucher.controller';

describe('Journal Voucher API numbering contract', () => {
  it('exposes document actions without a separate number suggestion route', () => {
    const prototype = JournalVoucherController.prototype;
    const paths = Object.getOwnPropertyNames(prototype)
      .filter((name) => name !== 'constructor')
      .map((name) => Reflect.getMetadata(PATH_METADATA, prototype[name]));

    expect(paths).not.toContain('transaction-number');
    expect(paths).toEqual(
      expect.arrayContaining(['lookups', 'maintenance-types', 'import/analyze', 'payment-voucher-usage', 'copy-from/candidates', ':id/status']),
    );
  });
});
