import { BadRequestException } from '@nestjs/common';
import { ChartAccountLevel, type ChartAccountType } from '#gr8neo/prisma/books';
import type { ParsedChartAccountCode } from '../types/chart-account-code.type';
import {
  AccountLevelLabels,
  ChartAccountLevelOrder,
  DefaultChartCodeSettings,
  DefaultSegmentDigits,
  type ChartAccountSubGroup,
  type ChartCodeSettings,
  type SegmentDigits,
} from '../settings/chart-code-settings';

const DigitsPattern = /^\d+$/;

function codeLength(digits: SegmentDigits) {
  return ChartAccountLevelOrder.reduce((sum, level) => sum + digits[level], 0);
}

function levelIndex(level: ChartAccountLevel) {
  return ChartAccountLevelOrder.indexOf(level);
}

/** Digits before the end of this level's segment, e.g. SUB1 in 1-2-2-2-3 is 3. */
function prefixLength(level: ChartAccountLevel, digits: SegmentDigits) {
  return ChartAccountLevelOrder.slice(0, levelIndex(level) + 1).reduce((sum, item) => sum + digits[item], 0);
}

/** True when the code fits the segment layout (default: 10 digits, 1-2-2-2-3); uploaded charts can use any code. */
export function isStructuredAccountCode(code: string, digits: SegmentDigits = DefaultSegmentDigits) {
  return DigitsPattern.test(code) && code.length === codeLength(digits);
}

export function parseChartAccountCode(code: string, digits: SegmentDigits = DefaultSegmentDigits): ParsedChartAccountCode {
  if (!isStructuredAccountCode(code, digits)) {
    throw new BadRequestException(`Account code must be a ${codeLength(digits)}-digit number.`);
  }

  let offset = 0;
  const parts = {} as ParsedChartAccountCode;
  for (const level of ChartAccountLevelOrder) {
    const width = digits[level];
    parts[level] = width === 0 ? 0 : Number(code.slice(offset, offset + width));
    offset += width;
  }
  return parts;
}

export function buildChartAccountCode(parts: ParsedChartAccountCode, digits: SegmentDigits = DefaultSegmentDigits) {
  return ChartAccountLevelOrder.map((level) => formatSegment(parts[level], digits[level], AccountLevelLabels[level])).join('');
}

/** Levels a parent can hold: the next used sub level, and Specific under any sub level. A 0-digit level is skipped. */
export function getAllowedChildLevels(parentLevel: ChartAccountLevel, digits: SegmentDigits = DefaultSegmentDigits): ChartAccountLevel[] {
  if (parentLevel === ChartAccountLevel.SPECIFIC) return [];
  const nextSubLevel = ChartAccountLevelOrder.slice(levelIndex(parentLevel) + 1, levelIndex(ChartAccountLevel.SPECIFIC)).find((level) => digits[level] > 0);
  const levels = nextSubLevel ? [nextSubLevel] : [];
  return parentLevel === ChartAccountLevel.MAJOR && nextSubLevel ? levels : [...levels, ChartAccountLevel.SPECIFIC];
}

export function assertCanCreateAccountLevel(
  parentLevel: ChartAccountLevel | null,
  accountLevel: ChartAccountLevel,
  digits: SegmentDigits = DefaultSegmentDigits,
) {
  if (digits[accountLevel] === 0) {
    throw new BadRequestException(`${AccountLevelLabels[accountLevel]} is not used by the account code format in Module Settings.`);
  }

  if (!parentLevel) {
    if (accountLevel !== ChartAccountLevel.MAJOR) {
      throw new BadRequestException('Only Major Account can omit a parent.');
    }

    return;
  }

  if (!getAllowedChildLevels(parentLevel, digits).includes(accountLevel)) {
    throw new BadRequestException(`${AccountLevelLabels[accountLevel]} cannot be created under ${AccountLevelLabels[parentLevel]}.`);
  }
}

export function inferAccountLevelFromCode(code: string, digits: SegmentDigits = DefaultSegmentDigits): ChartAccountLevel {
  const parts = parseChartAccountCode(code, digits);
  return [...ChartAccountLevelOrder].reverse().find((level) => parts[level] > 0) ?? ChartAccountLevel.MAJOR;
}

/** The sub-groups (SUB1 ranges) of a type; empty when the type has none. */
export function getSubGroups(settings: Pick<ChartCodeSettings, 'subGroups'>, accountType: ChartAccountType | null | undefined) {
  return accountType ? settings.subGroups.filter((group) => group.accountType === accountType) : [];
}

export function generateNextAccountCodeFromSiblings({
  parentCode,
  accountLevel,
  siblingCodes,
  accountType,
  subGroupName,
  settings = DefaultChartCodeSettings,
}: {
  parentCode: string | null;
  accountLevel: ChartAccountLevel;
  siblingCodes: string[];
  /** Needed for a Major account: its code is the type prefix. */
  accountType?: ChartAccountType | null;
  /** Sub Account 1 only: the sub-group range to number in; defaults to the first range with a free number. */
  subGroupName?: string | null;
  settings?: Pick<ChartCodeSettings, 'segmentDigits' | 'typePrefixes' | 'subGroups' | 'numberingStep' | 'reuseGaps'>;
}) {
  const digits = settings.segmentDigits;

  // A parent with its own (uploaded) code gets children numbered after it: CASH -> CASH-001, CASH-002.
  if (parentCode && !isStructuredAccountCode(parentCode, digits)) {
    const childPattern = new RegExp(`^${parentCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-(\\d+)$`);
    const used = siblingCodes.flatMap((code) => {
      const match = childPattern.exec(code);
      return match ? [Number(match[1])] : [];
    });
    return `${parentCode}-${String(pickSequence(used, { min: 1, max: 999, step: 1, reuseGaps: true })).padStart(3, '0')}`;
  }

  const parts: ParsedChartAccountCode = parentCode ? parseChartAccountCode(parentCode, digits) : { MAJOR: 0, SUB1: 0, SUB2: 0, SUB3: 0, SPECIFIC: 0 };
  const used = siblingCodes.filter((code) => isStructuredAccountCode(code, digits)).map((code) => parseChartAccountCode(code, digits)[accountLevel]);
  const max = 10 ** digits[accountLevel] - 1;

  if (accountLevel === ChartAccountLevel.MAJOR && accountType) {
    const prefix = settings.typePrefixes[accountType].find((value) => !used.includes(value));
    if (prefix === undefined) {
      throw new BadRequestException(
        `Every Major Account number for ${accountType} (${settings.typePrefixes[accountType].join(', ')}) is used. Add one in Module Settings.`,
      );
    }
    parts[accountLevel] = prefix;
    return buildChartAccountCode(parts, digits);
  }

  const ranges = accountLevel === ChartAccountLevel.SUB1 ? getSubGroups(settings, accountType) : [];
  const chosen = subGroupName ? ranges.filter((group) => group.name === subGroupName) : ranges;
  if (subGroupName && chosen.length === 0) {
    throw new BadRequestException(`Sub-group ${subGroupName} is not set for ${accountType ?? 'this type'} in Module Settings.`);
  }

  const options = { step: settings.numberingStep, reuseGaps: settings.reuseGaps };
  parts[accountLevel] = chosen.length > 0 ? pickFromRanges(used, chosen, options) : pickSequence(used, { min: options.step, max, ...options });
  return buildChartAccountCode(parts, digits);
}

function pickFromRanges(used: number[], ranges: ChartAccountSubGroup[], options: { step: number; reuseGaps: boolean }) {
  for (const range of ranges) {
    const inRange = used.filter((value) => value >= range.from && value <= range.to);
    const next = trySequence(inRange, { min: range.from, max: range.to, ...options });
    if (next !== null) return next;
  }
  throw new BadRequestException('No account code is available in the selected sub-group.');
}

function trySequence(used: number[], { min, max, step, reuseGaps }: { min: number; max: number; step: number; reuseGaps: boolean }) {
  const taken = new Set(used);
  // Without gap reuse, numbering continues after the highest code already used.
  const floor = reuseGaps || used.length === 0 ? 0 : Math.max(...used);
  for (let value = Math.max(min, 1); value <= max; value += step) {
    if (value > floor && !taken.has(value)) return value;
  }
  return null;
}

function pickSequence(used: number[], options: { min: number; max: number; step: number; reuseGaps: boolean }) {
  const next = trySequence(used, options);
  if (next === null) {
    throw new BadRequestException('No account code is available at this level.');
  }
  return next;
}

/** Why a structured code breaks the format, or null when it fits. */
export function validateAccountCode({
  code,
  accountLevel,
  accountType,
  parentCode,
  settings,
}: {
  code: string;
  accountLevel: ChartAccountLevel;
  accountType: ChartAccountType | null | undefined;
  parentCode: string | null;
  settings: Pick<ChartCodeSettings, 'segmentDigits' | 'typePrefixes' | 'subGroups'>;
}): string | null {
  const digits = settings.segmentDigits;
  if (!isStructuredAccountCode(code, digits)) {
    return `Account code must be a ${codeLength(digits)}-digit number.`;
  }
  if (digits[accountLevel] === 0) {
    return `${AccountLevelLabels[accountLevel]} is not used by the account code format.`;
  }

  const parts = parseChartAccountCode(code, digits);
  const ownIndex = levelIndex(accountLevel);
  if (parts[accountLevel] === 0) {
    return `The ${AccountLevelLabels[accountLevel]} part of the code cannot be zero.`;
  }
  if (ChartAccountLevelOrder.slice(ownIndex + 1).some((level) => parts[level] !== 0)) {
    return `A ${AccountLevelLabels[accountLevel]} code must end in zeros after its own part.`;
  }

  if (parentCode !== null) {
    if (!isStructuredAccountCode(parentCode, digits)) {
      return 'The parent account code does not fit the account code format.';
    }
    const parentParts = parseChartAccountCode(parentCode, digits);
    if (ChartAccountLevelOrder.slice(0, ownIndex).some((level) => parts[level] !== parentParts[level])) {
      return `Account code must start with the parent code ${parentCode.slice(0, prefixLength(ChartAccountLevelOrder[ownIndex - 1], digits))}.`;
    }
  }

  const prefixes = accountType ? settings.typePrefixes[accountType] : [];
  if (accountType && !prefixes.includes(parts[ChartAccountLevel.MAJOR])) {
    const allowed = prefixes.map((prefix) => String(prefix).padStart(digits[ChartAccountLevel.MAJOR], '0')).join(' or ');
    return `${accountType} account codes must start with ${allowed}.`;
  }

  const ranges = accountLevel === ChartAccountLevel.SUB1 ? getSubGroups(settings, accountType) : [];
  if (ranges.length > 0 && !ranges.some((group) => parts[ChartAccountLevel.SUB1] >= group.from && parts[ChartAccountLevel.SUB1] <= group.to)) {
    return `The Sub Account 1 part must fall in a sub-group range: ${ranges.map((group) => `${group.name} ${group.from}-${group.to}`).join(', ')}.`;
  }

  return null;
}

function formatSegment(value: number, width: number, label: string) {
  const maxValue = 10 ** width - 1;

  if (!Number.isInteger(value) || value < 0 || value > maxValue) {
    throw new BadRequestException(`${label} account code segment is invalid.`);
  }

  return width === 0 ? '' : String(value).padStart(width, '0');
}

export function replaceChartAccountCodePrefix(
  descendantCode: string,
  newAncestorCode: string,
  ancestorLevel: ChartAccountLevel,
  digits: SegmentDigits = DefaultSegmentDigits,
) {
  const length = prefixLength(ancestorLevel, digits);

  return newAncestorCode.slice(0, length) + descendantCode.slice(length);
}
