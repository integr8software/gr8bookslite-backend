import { ChartAccountLevel } from '#gr8neo/prisma/books';
import { codeFitsPatterns, codePatternReason, codePatternRegex } from '../../financial-setup/chart-of-accounts/utils/chart-account-code.util';
import { deriveCodePatternsByShape, sanitizeCodePatterns } from './chart-code-pattern.util';

const rows = [
  { accountCode: '1', accountLevel: ChartAccountLevel.MAJOR },
  { accountCode: '11', accountLevel: ChartAccountLevel.SUB1 },
  { accountCode: '1150-001', accountLevel: ChartAccountLevel.SPECIFIC },
  { accountCode: '1150-002', accountLevel: ChartAccountLevel.SPECIFIC },
  { accountCode: 'AR.01', accountLevel: ChartAccountLevel.SPECIFIC },
];

describe('chart code patterns', () => {
  it('reads 9 as a digit, A as a letter and other characters as typed', () => {
    expect(codePatternRegex('99.A9').test('12.B3')).toBe(true);
    expect(codePatternRegex('99.A9').test('12xB3')).toBe(false);
    expect(codeFitsPatterns('1150-001', ['9999-999'])).toBe(true);
    expect(codePatternReason('1150', ChartAccountLevel.SPECIFIC, { SPECIFIC: ['9999-999'] })).toContain('9999-999');
    expect(codePatternReason('anything', ChartAccountLevel.SUB1, { SPECIFIC: ['9999-999'] })).toBeNull();
  });

  it('derives the distinct shapes per level, most common first', () => {
    expect(deriveCodePatternsByShape(rows)).toEqual({ MAJOR: ['9'], SUB1: ['99'], SPECIFIC: ['9999-999', 'AA.99'] });
  });

  it('drops invalid or unused AI masks and adds a shape for every code no mask fits', () => {
    const patterns = sanitizeCodePatterns({ patterns: { MAJOR: ['9'], SUB1: ['has space', '999'], SPECIFIC: ['9999-999', 42] } }, rows);

    expect(patterns).toEqual({ MAJOR: ['9'], SUB1: ['99'], SPECIFIC: ['9999-999', 'AA.99'] });
    rows.forEach((row) => expect(codePatternReason(row.accountCode, row.accountLevel, patterns)).toBeNull());
  });

  it('leaves a level without a pattern when its codes need more than five masks', () => {
    const mixed = ['1', '1-1', '1.1', '1/1', 'A1', 'AA1'].map((accountCode) => ({ accountCode, accountLevel: ChartAccountLevel.SUB2 }));

    expect(sanitizeCodePatterns(null, mixed)).toEqual({});
  });
});
