import { ChartAccountLevel } from '#gr8neo/prisma/books';
import {
  ChartAccountLevelOrder,
  MaxAccountCodeLength,
  MaxCodePatternsPerLevel,
  type ChartCodePatterns,
} from '../../financial-setup/chart-of-accounts/settings/chart-code-settings';
import { codeFitsPatterns, codeShape } from '../../financial-setup/chart-of-accounts/utils/chart-account-code.util';

export type ChartCodePatternRow = { accountCode: string; accountLevel: ChartAccountLevel };

export const ChartCodePatternAiPrompt = `You describe the account code layout of a company's Chart of Accounts.
You receive "accounts": each with "code" and "level" (MAJOR, SUB1, SUB2, SUB3 or SPECIFIC).
Return JSON only: {"patterns":{"MAJOR":["9"],"SUB1":["99"],"SUB2":[],"SUB3":[],"SPECIFIC":["9999-999"]}}
A pattern is a mask: 9 stands for one digit, A for one letter, and any other character is written as it appears (for example - or .).
Rules: give each level the fewest masks that together fit every code of that level, at most ${MaxCodePatternsPerLevel} masks per level.
Each mask is at most ${MaxAccountCodeLength} characters and has no spaces. Leave a level empty when it has no codes.`;

const ValidMask = /^\S{1,20}$/;

export function deriveCodePatternsByShape(rows: readonly ChartCodePatternRow[]): ChartCodePatterns {
  const patterns: ChartCodePatterns = {};
  for (const level of ChartAccountLevelOrder) {
    const counts = new Map<string, number>();
    rows
      .filter((row) => row.accountLevel === level)
      .forEach((row) => counts.set(codeShape(row.accountCode), (counts.get(codeShape(row.accountCode)) ?? 0) + 1));
    const shapes = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([shape]) => shape);
    if (shapes.length > 0) patterns[level] = shapes;
  }
  return patterns;
}

export function sanitizeCodePatterns(answer: unknown, rows: readonly ChartCodePatternRow[]): ChartCodePatterns {
  const raw = (answer as { patterns?: Record<string, unknown> } | null)?.patterns ?? {};
  const patterns: ChartCodePatterns = {};
  for (const level of ChartAccountLevelOrder) {
    const codes = rows.filter((row) => row.accountLevel === level).map((row) => row.accountCode);
    if (codes.length === 0) continue;
    const offered = Array.isArray(raw[level]) ? (raw[level] as unknown[]) : [];
    const masks = [
      ...new Set(
        offered
          .filter((mask): mask is string => typeof mask === 'string' && ValidMask.test(mask.trim()))
          .map((mask) => mask.trim())
          .filter((mask) => codes.some((code) => codeFitsPatterns(code, [mask]))),
      ),
    ];
    for (const code of codes) {
      if (!codeFitsPatterns(code, masks)) masks.push(codeShape(code));
    }
    const valid = masks.every((mask) => ValidMask.test(mask));
    if (valid && masks.length <= MaxCodePatternsPerLevel) patterns[level] = masks;
  }
  return patterns;
}
