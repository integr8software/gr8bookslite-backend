import { BadRequestException } from '@nestjs/common';
import { ChartAccountLevel } from '#gr8neo/prisma/books';
import {
  assertCanCreateAccountLevel,
  generateNextAccountCodeFromSiblings,
  inferAccountLevelFromCode,
  parseChartAccountCode,
  replaceChartAccountCodePrefix,
} from './chart-account-code.util';

describe('chart-account-code.util', () => {
  it('parses valid 10-digit account codes', () => {
    expect(parseChartAccountCode('1010301001')).toEqual({
      major: 1,
      sub1: 1,
      sub2: 3,
      sub3: 1,
      specific: 1,
    });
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

  it('generates a Sub3 code directly under a Sub1 when Sub2 is absent', () => {
    expect(
      generateNextAccountCodeFromSiblings({
        parentCode: '2010000000',
        accountLevel: ChartAccountLevel.SUB3,
        siblingCodes: ['2010001000'],
      }),
    ).toBe('2010002000');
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

  it('generates specific account codes directly under an income statement major', () => {
    expect(
      generateNextAccountCodeFromSiblings({
        parentCode: '4000000000',
        accountLevel: ChartAccountLevel.SPECIFIC,
        siblingCodes: ['4000000001', '4000000002'],
      }),
    ).toBe('4000000003');
  });

  it('allows grouping levels to skip absent intermediate groups', () => {
    expect(() => assertCanCreateAccountLevel(ChartAccountLevel.SUB1, ChartAccountLevel.SUB3)).not.toThrow();
    expect(() => assertCanCreateAccountLevel(ChartAccountLevel.MAJOR, ChartAccountLevel.SUB2)).not.toThrow();
    expect(() => assertCanCreateAccountLevel(ChartAccountLevel.MAJOR, ChartAccountLevel.SUB3)).not.toThrow();
    expect(() => assertCanCreateAccountLevel(ChartAccountLevel.SUB3, ChartAccountLevel.SUB2)).toThrow(BadRequestException);
  });

  it('allows specific accounts directly under any major account', () => {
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
