import { BadRequestException } from '@nestjs/common';
import { ChartAccountLevel } from '#gr8neo/prisma/books';
import {
  assertCanCreateAccountLevel,
  generateNextAccountCodeFromSiblings,
  inferAccountLevelFromCode,
  parseChartAccountCode,
  getAllowedChildLevels,
  replaceChartAccountCodePrefix,
  validateAccountCode,
} from './chart-account-code.util';
import { DefaultChartCodeSettings, toChartCodeSettings } from '../settings/chart-code-settings';

describe('chart-account-code.util', () => {
  it('parses valid 10-digit account codes', () => {
    expect(parseChartAccountCode('1010301001')).toEqual({ MAJOR: 1, SUB1: 1, SUB2: 3, SUB3: 1, SPECIFIC: 1 });
  });

  it('rejects malformed account codes', () => {
    expect(() => parseChartAccountCode('101')).toThrow(BadRequestException);
  });

  it('infers the account level from populated code segments', () => {
    expect(inferAccountLevelFromCode('1000000000')).toBe(ChartAccountLevel.MAJOR);
    expect(inferAccountLevelFromCode('1010000000')).toBe(ChartAccountLevel.SUB1);
    expect(inferAccountLevelFromCode('1010300000')).toBe(ChartAccountLevel.SUB2);
    expect(inferAccountLevelFromCode('1010301000')).toBe(ChartAccountLevel.SUB3);
    expect(inferAccountLevelFromCode('1010301001')).toBe(ChartAccountLevel.SPECIFIC);
  });

  it('generates major accounts and fills gaps', () => {
    expect(
      generateNextAccountCodeFromSiblings({
        parentCode: null,
        accountLevel: ChartAccountLevel.MAJOR,
        siblingCodes: ['1000000000', '3000000000'],
      }),
    ).toBe('2000000000');
  });

  it('generates Sub1 accounts and fills gaps', () => {
    expect(
      generateNextAccountCodeFromSiblings({
        parentCode: '1000000000',
        accountLevel: ChartAccountLevel.SUB1,
        siblingCodes: ['1010000000', '1020000000', '1050000000'],
      }),
    ).toBe('1030000000');
  });

  it('generates Sub2 accounts and fills gaps', () => {
    expect(
      generateNextAccountCodeFromSiblings({
        parentCode: '1010000000',
        accountLevel: ChartAccountLevel.SUB2,
        siblingCodes: ['1010100000', '1010300000'],
      }),
    ).toBe('1010200000');
  });

  it('generates Sub3 accounts and fills gaps', () => {
    expect(
      generateNextAccountCodeFromSiblings({
        parentCode: '1010300000',
        accountLevel: ChartAccountLevel.SUB3,
        siblingCodes: ['1010301000', '1010303000'],
      }),
    ).toBe('1010302000');
  });

  it('generates specific account codes under sub accounts', () => {
    expect(
      generateNextAccountCodeFromSiblings({
        parentCode: '1010300000',
        accountLevel: ChartAccountLevel.SPECIFIC,
        siblingCodes: ['1010300001', '1010300002', '1010300005'],
      }),
    ).toBe('1010300003');
  });

  // Decision 2026-12-15: a level may be skipped, as the standard chart does (Sub Account 3 under Sub Account 1).
  it('allows any lower sub level under a parent', () => {
    expect(() => assertCanCreateAccountLevel(ChartAccountLevel.SUB1, ChartAccountLevel.SUB3)).not.toThrow();
    expect(() => assertCanCreateAccountLevel(ChartAccountLevel.MAJOR, ChartAccountLevel.SUB2)).not.toThrow();
    expect(getAllowedChildLevels(ChartAccountLevel.MAJOR)).toEqual([
      ChartAccountLevel.SUB1,
      ChartAccountLevel.SUB2,
      ChartAccountLevel.SUB3,
      ChartAccountLevel.SPECIFIC,
    ]);
  });

  it('rejects a higher or equal level under a parent', () => {
    expect(() => assertCanCreateAccountLevel(ChartAccountLevel.SUB2, ChartAccountLevel.SUB1)).toThrow(BadRequestException);
    expect(() => assertCanCreateAccountLevel(ChartAccountLevel.SUB2, ChartAccountLevel.SUB2)).toThrow(BadRequestException);
  });

  it('accepts the code of a skipped level in the structured format', () => {
    expect(
      validateAccountCode({
        code: '2010001000',
        accountLevel: ChartAccountLevel.SUB3,
        accountType: null,
        parentCode: '2010000000',
        settings: DefaultChartCodeSettings,
      }),
    ).toBeNull();
  });

  it('allows specific accounts directly under major accounts when there is no sub account', () => {
    expect(() => assertCanCreateAccountLevel(ChartAccountLevel.MAJOR, ChartAccountLevel.SPECIFIC)).not.toThrow();
  });

  it('allows specific accounts under sub account 1, 2, or 3', () => {
    expect(() => assertCanCreateAccountLevel(ChartAccountLevel.SUB1, ChartAccountLevel.SPECIFIC)).not.toThrow();
    expect(() => assertCanCreateAccountLevel(ChartAccountLevel.SUB2, ChartAccountLevel.SPECIFIC)).not.toThrow();
    expect(() => assertCanCreateAccountLevel(ChartAccountLevel.SUB3, ChartAccountLevel.SPECIFIC)).not.toThrow();
  });

  it('rejects child accounts under specific accounts', () => {
    expect(() => assertCanCreateAccountLevel(ChartAccountLevel.SPECIFIC, ChartAccountLevel.SUB1)).toThrow(BadRequestException);
  });

  it('rewrites descendant codes under a moved ancestor', () => {
    expect(replaceChartAccountCodePrefix('1010203004', '1030000000', ChartAccountLevel.SUB1)).toBe('1030203004');
    expect(replaceChartAccountCodePrefix('1010203004', '1010500000', ChartAccountLevel.SUB2)).toBe('1010503004');
    expect(replaceChartAccountCodePrefix('1010203004', '2000000000', ChartAccountLevel.MAJOR)).toBe('2010203004');
  });
});

describe('generateNextAccountCodeFromSiblings with uploaded codes', () => {
  it('numbers children after a parent with its own code', () => {
    expect(
      generateNextAccountCodeFromSiblings({
        parentCode: 'CASH.01',
        accountLevel: ChartAccountLevel.SPECIFIC,
        siblingCodes: ['CASH.01-001', 'CASH.01-003', 'OTHER'],
      }),
    ).toBe('CASH.01-002');
  });

  it('ignores uploaded sibling codes under a structured parent', () => {
    expect(
      generateNextAccountCodeFromSiblings({ parentCode: '1010101000', accountLevel: ChartAccountLevel.SPECIFIC, siblingCodes: ['1010101001', 'PETTY'] }),
    ).toBe('1010101002');
  });
});

describe('chart-account-code.util with Module Settings formats', () => {
  // 1-2-0-0-3: Major, Sub1, Specific; Sub2 and Sub3 unused.
  const short = toChartCodeSettings({ segmentDigits: { MAJOR: 1, SUB1: 2, SUB2: 0, SUB3: 0, SPECIFIC: 3 } });

  it('parses and builds a layout without Sub2 and Sub3', () => {
    expect(parseChartAccountCode('101005', short.segmentDigits)).toEqual({ MAJOR: 1, SUB1: 1, SUB2: 0, SUB3: 0, SPECIFIC: 5 });
    expect(replaceChartAccountCodePrefix('101005', '102000', ChartAccountLevel.SUB1, short.segmentDigits)).toBe('102005');
  });

  it('skips unused levels in the allowed children', () => {
    expect(getAllowedChildLevels(ChartAccountLevel.SUB1, short.segmentDigits)).toEqual([ChartAccountLevel.SPECIFIC]);
    expect(() => assertCanCreateAccountLevel(ChartAccountLevel.SUB1, ChartAccountLevel.SUB2, short.segmentDigits)).toThrow('not used');
  });

  it('numbers a Major account from its type prefix', () => {
    const settings = toChartCodeSettings({});
    const next = (siblingCodes: string[]) =>
      generateNextAccountCodeFromSiblings({ parentCode: null, accountLevel: ChartAccountLevel.MAJOR, accountType: 'EXPENSE', siblingCodes, settings });

    expect(next([])).toBe('5000000000');
    expect(next(['5000000000'])).toBe('6000000000');
    expect(() => next(['5000000000', '6000000000'])).toThrow('Every Major Account number for EXPENSE');
  });

  it('numbers Sub Account 1 inside a sub-group range', () => {
    const settings = toChartCodeSettings({
      subGroups: [
        { accountType: 'ASSET', name: 'Current Assets', from: 1, to: 2 },
        { accountType: 'ASSET', name: 'Non-current Assets', from: 10, to: 19 },
      ],
    });
    const next = (siblingCodes: string[], subGroupName?: string) =>
      generateNextAccountCodeFromSiblings({
        parentCode: '1000000000',
        accountLevel: ChartAccountLevel.SUB1,
        accountType: 'ASSET',
        siblingCodes,
        subGroupName,
        settings,
      });

    expect(next([])).toBe('1010000000');
    expect(next(['1010000000', '1020000000'])).toBe('1100000000');
    expect(next([], 'Non-current Assets')).toBe('1100000000');
    expect(() => next([], 'Other')).toThrow('Sub-group Other is not set');
  });

  it('applies the numbering step and gap reuse', () => {
    const stepped = toChartCodeSettings({ numberingStep: 10 });
    const noGaps = toChartCodeSettings({ reuseGaps: false });
    const specific = (settings: typeof stepped, siblingCodes: string[]) =>
      generateNextAccountCodeFromSiblings({ parentCode: '1010100000', accountLevel: ChartAccountLevel.SPECIFIC, siblingCodes, settings });

    expect(specific(stepped, ['1010100010'])).toBe('1010100020');
    expect(specific(noGaps, ['1010100001', '1010100005'])).toBe('1010100006');
  });

  it('explains why a code breaks the format', () => {
    const settings = toChartCodeSettings({ subGroups: [{ accountType: 'ASSET', name: 'Current Assets', from: 1, to: 9 }] });
    const check = (code: string, accountLevel: ChartAccountLevel, parentCode: string | null, accountType = 'ASSET' as const) =>
      validateAccountCode({ code, accountLevel, accountType, parentCode, settings });

    expect(check('1010100001', ChartAccountLevel.SPECIFIC, '1010100000')).toBeNull();
    expect(check('101', ChartAccountLevel.SPECIFIC, '1010100000')).toBe('Account code must be a 10-digit number.');
    expect(check('1020100001', ChartAccountLevel.SPECIFIC, '1010100000')).toContain('must start with the parent code');
    expect(check('1010100000', ChartAccountLevel.SPECIFIC, '1010100000')).toContain('cannot be zero');
    expect(check('1010000005', ChartAccountLevel.SUB1, '1000000000')).toContain('must end in zeros');
    expect(check('2000000000', ChartAccountLevel.MAJOR, null)).toBe('ASSET account codes must start with 1.');
    expect(check('1100000000', ChartAccountLevel.SUB1, '1000000000')).toContain('sub-group range: Current Assets 1-9');
  });
});
