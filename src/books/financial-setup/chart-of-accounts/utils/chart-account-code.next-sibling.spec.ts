import { nextSiblingCode } from './chart-account-code.util';

describe('nextSiblingCode', () => {
  it('continues the siblings step inside the parent block', () => {
    expect(nextSiblingCode('1150000', ['1150100', '1150200', '1150201', '1150210'], new Set())).toBe('1150220');
    expect(nextSiblingCode('2130000', ['2130100', '2130200', '2130300', '2130600'], new Set())).toBe('2130700');
    expect(nextSiblingCode('2130000', ['2130100', '2130200'], new Set(['2130300']))).toBe('2130400');
  });

  it('uses a step from the parent when it has no siblings, and falls back to a suffix', () => {
    expect(nextSiblingCode('4800000', [], new Set())).toBe('4801000');
    expect(nextSiblingCode('CASH', ['CASH-001'], new Set(['CASH-001']))).toBe('CASH-002');
    expect(nextSiblingCode('1000009', ['1000009'], new Set())).toBe('1000009-001');
    const majorSiblings = ['5001000', '5037000', '5900000'];
    expect(nextSiblingCode('5000000', majorSiblings, new Set(majorSiblings))).toBe('5100000');
  });

  it('gives only a code that fits the level pattern, ignoring siblings that do not', () => {
    const subAccount1 = (code: string) => /^\d{3}0000$/.test(code);
    expect(nextSiblingCode('5000000', ['5000001', '5000002'], new Set(), subAccount1)).toBe('5010000');
    expect(nextSiblingCode('CASH', [], new Set(), () => false)).toBe('');
  });
});
