import { BadRequestException } from '@nestjs/common';
import { ChartAccountLevel, ChartAccountType, type Prisma } from '#gr8neo/prisma/books';

export const ChartOfAccountsSettingsModuleCode = 'COA';

export const ChartAccountCodeModes = ['STRUCTURED', 'CUSTOM'] as const;
export type ChartAccountCodeMode = (typeof ChartAccountCodeModes)[number];

export const ChartAccountCodeSeparators = ['', '-', '.'] as const;
export type ChartAccountCodeSeparator = (typeof ChartAccountCodeSeparators)[number];

export const ChartAccountNumberingSteps = [1, 5, 10] as const;

export const ChartAccountLevelOrder = [
  ChartAccountLevel.MAJOR,
  ChartAccountLevel.SUB1,
  ChartAccountLevel.SUB2,
  ChartAccountLevel.SUB3,
  ChartAccountLevel.SPECIFIC,
] as const;

export type SegmentDigits = Record<ChartAccountLevel, number>;
export type TypePrefixes = Record<ChartAccountType, number[]>;
export type ChartAccountSubGroup = { accountType: ChartAccountType; name: string; from: number; to: number };
export type ChartCodePatterns = Partial<Record<ChartAccountLevel, string[]>>;

export type ChartCodeSettings = {
  codeMode: ChartAccountCodeMode;
  segmentDigits: SegmentDigits;
  typePrefixes: TypePrefixes;
  subGroups: ChartAccountSubGroup[];
  separator: ChartAccountCodeSeparator;
  allowCodeOverride: boolean;
  numberingStep: number;
  reuseGaps: boolean;
  codePatterns: ChartCodePatterns;
};

export const SegmentDigitLimits: Record<ChartAccountLevel, { min: number; max: number }> = {
  [ChartAccountLevel.MAJOR]: { min: 1, max: 2 },
  [ChartAccountLevel.SUB1]: { min: 1, max: 4 },
  [ChartAccountLevel.SUB2]: { min: 0, max: 4 },
  [ChartAccountLevel.SUB3]: { min: 0, max: 4 },
  [ChartAccountLevel.SPECIFIC]: { min: 1, max: 5 },
};

export const MaxAccountCodeLength = 20;

export const DefaultSegmentDigits: SegmentDigits = {
  [ChartAccountLevel.MAJOR]: 1,
  [ChartAccountLevel.SUB1]: 2,
  [ChartAccountLevel.SUB2]: 2,
  [ChartAccountLevel.SUB3]: 2,
  [ChartAccountLevel.SPECIFIC]: 3,
};

export const DefaultTypePrefixes: TypePrefixes = {
  [ChartAccountType.ASSET]: [1],
  [ChartAccountType.LIABILITY]: [2],
  [ChartAccountType.EQUITY]: [3],
  [ChartAccountType.REVENUE]: [4],
  [ChartAccountType.EXPENSE]: [5, 6],
};

export const DefaultChartCodeSettings: ChartCodeSettings = {
  codeMode: 'STRUCTURED',
  segmentDigits: DefaultSegmentDigits,
  typePrefixes: DefaultTypePrefixes,
  subGroups: [],
  separator: '',
  allowCodeOverride: false,
  numberingStep: 1,
  reuseGaps: true,
  codePatterns: {},
};

export const MaxCodePatternsPerLevel = 5;
const CodePatternShape = /^\S{1,20}$/;

export const AccountLevelLabels: Record<ChartAccountLevel, string> = {
  [ChartAccountLevel.MAJOR]: 'Major Account',
  [ChartAccountLevel.SUB1]: 'Sub Account 1',
  [ChartAccountLevel.SUB2]: 'Sub Account 2',
  [ChartAccountLevel.SUB3]: 'Sub Account 3',
  [ChartAccountLevel.SPECIFIC]: 'Specific Account',
};

export function toChartCodeSettings(stored: Record<string, unknown> | null | undefined): ChartCodeSettings {
  const value = (stored ?? {}) as Partial<ChartCodeSettings>;
  return {
    codeMode: value.codeMode === 'CUSTOM' ? 'CUSTOM' : 'STRUCTURED',
    segmentDigits: { ...DefaultSegmentDigits, ...(value.segmentDigits ?? {}) },
    typePrefixes: { ...DefaultTypePrefixes, ...(value.typePrefixes ?? {}) },
    subGroups: Array.isArray(value.subGroups) ? value.subGroups : [],
    separator: ChartAccountCodeSeparators.includes(value.separator as ChartAccountCodeSeparator) ? (value.separator as ChartAccountCodeSeparator) : '',
    allowCodeOverride: value.allowCodeOverride === true,
    numberingStep: ChartAccountNumberingSteps.includes(value.numberingStep as 1) ? (value.numberingStep as number) : 1,
    reuseGaps: value.reuseGaps !== false,
    codePatterns: toCodePatterns(value.codePatterns),
  };
}

function toCodePatterns(value: unknown): ChartCodePatterns {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const patterns: ChartCodePatterns = {};
  for (const level of ChartAccountLevelOrder) {
    const masks = (value as Record<string, unknown>)[level];
    if (!Array.isArray(masks)) continue;
    const kept = [
      ...new Set(
        masks
          .filter((mask): mask is string => typeof mask === 'string')
          .map((mask) => mask.trim())
          .filter(Boolean),
      ),
    ];
    if (kept.length > 0) patterns[level] = kept;
  }
  return patterns;
}

export async function readChartCodeSettings(client: { moduleSetting: Prisma.TransactionClient['moduleSetting'] }, companyId: number) {
  const row = await client.moduleSetting.findFirst({
    where: { companyId, branchUnitId: null, moduleCode: ChartOfAccountsSettingsModuleCode },
    orderBy: { id: 'asc' },
    select: { settings: true },
  });
  const stored = row?.settings && typeof row.settings === 'object' && !Array.isArray(row.settings) ? (row.settings as Record<string, unknown>) : null;
  return toChartCodeSettings(stored);
}

export function assertValidCodeSettings(settings: ChartCodeSettings) {
  for (const level of ChartAccountLevelOrder) {
    const digits = settings.segmentDigits[level];
    const { min, max } = SegmentDigitLimits[level];
    if (!Number.isInteger(digits) || digits < min || digits > max) {
      throw new BadRequestException(`${AccountLevelLabels[level]} must have ${min} to ${max} digits.`);
    }
  }

  const total = ChartAccountLevelOrder.reduce((sum, level) => sum + settings.segmentDigits[level], 0);
  if (total > MaxAccountCodeLength) {
    throw new BadRequestException(`Account codes can have at most ${MaxAccountCodeLength} digits. This format has ${total}.`);
  }

  const majorMax = 10 ** settings.segmentDigits[ChartAccountLevel.MAJOR] - 1;
  const seenPrefixes = new Map<number, ChartAccountType>();
  for (const type of Object.values(ChartAccountType)) {
    const prefixes = settings.typePrefixes[type];
    if (!Array.isArray(prefixes) || prefixes.length === 0) {
      throw new BadRequestException(`Set at least one Major Account number for ${type}.`);
    }
    for (const prefix of prefixes) {
      if (!Number.isInteger(prefix) || prefix < 1 || prefix > majorMax) {
        throw new BadRequestException(`${type} Major Account numbers must be from 1 to ${majorMax}.`);
      }
      const other = seenPrefixes.get(prefix);
      if (other) {
        throw new BadRequestException(`Major Account number ${prefix} is used by both ${other} and ${type}.`);
      }
      seenPrefixes.set(prefix, type);
    }
  }

  for (const level of ChartAccountLevelOrder) {
    const masks = settings.codePatterns[level] ?? [];
    if (masks.length > MaxCodePatternsPerLevel) {
      throw new BadRequestException(`${AccountLevelLabels[level]} can have at most ${MaxCodePatternsPerLevel} code patterns.`);
    }
    const bad = masks.find((mask) => !CodePatternShape.test(mask));
    if (bad !== undefined) {
      throw new BadRequestException(`Code pattern ${bad} for ${AccountLevelLabels[level]} must be 1 to ${MaxAccountCodeLength} characters without spaces.`);
    }
  }

  const sub1Max = 10 ** settings.segmentDigits[ChartAccountLevel.SUB1] - 1;
  for (const group of settings.subGroups) {
    if (!group.name.trim()) {
      throw new BadRequestException('Every sub-group needs a name.');
    }
    if (group.from < 1 || group.to > sub1Max || group.from > group.to) {
      throw new BadRequestException(`Sub-group ${group.name} must use numbers from 1 to ${sub1Max}, with From not above To.`);
    }
    const overlap = settings.subGroups.find(
      (other) => other !== group && other.accountType === group.accountType && other.from <= group.to && group.from <= other.to,
    );
    if (overlap) {
      throw new BadRequestException(`Sub-groups ${group.name} and ${overlap.name} overlap.`);
    }
    const sameName = settings.subGroups.find(
      (other) => other !== group && other.accountType === group.accountType && other.name.trim().toLowerCase() === group.name.trim().toLowerCase(),
    );
    if (sameName) {
      throw new BadRequestException(`Sub-group name ${group.name} is used twice for ${group.accountType}.`);
    }
  }
}
