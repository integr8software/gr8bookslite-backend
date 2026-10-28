import { resolveReceiptNo } from './receipt-number.util';

describe('resolveReceiptNo', () => {
  it('uses the generated transaction number when the receipt number mirrored the requested temporary number', () => {
    expect(resolveReceiptNo(' CR-TMP-000001 ', 'CR-TMP-000001', 'CR-2026-000001')).toBe('CR-2026-000001');
  });

  it('preserves a distinct receipt number after normalizing whitespace', () => {
    expect(resolveReceiptNo(' CUSTOMER-7 ', 'CR-TMP-000001', 'CR-2026-000001')).toBe('CUSTOMER-7');
  });

  it('uses the generated transaction number when no receipt number is supplied', () => {
    expect(resolveReceiptNo('   ', 'CR-TMP-000001', 'CR-2026-000001')).toBe('CR-2026-000001');
    expect(resolveReceiptNo(null, null, 'CR-2026-000001')).toBe('CR-2026-000001');
  });
});
