import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import { ChartAccountImportFields, type ChartAccountImportField, type AnalyzeChartAccountImportResponseDto } from './dto/analyze-chart-account-import.dto';

const aliases: Record<ChartAccountImportField, string[]> = {
  accountTitle: ['account title', 'account name', 'name', 'title', 'ledger account', 'acct title', 'accnt title'],
  sourceAccountCode: ['account code', 'account number', 'code', 'old account code', 'acct code', 'accnt code'],
  accountLevel: ['level', 'account level', 'hierarchy level', 'account group', 'grouping level', 'account sub type'],
  parentAccount: ['parent', 'parent account', 'parent account code', 'parent code', 'parent account name'],
  accountType: ['type', 'account type', 'classification'],
  normalBalance: ['account nature', 'nature', 'normal balance', 'debit credit'],
  statementSection: ['statement section', 'financial statement', 'report section'],
  description: ['description', 'details', 'remarks', 'notes'],
  reportAlias: ['report alias', 'report name', 'alias'],
  status: ['status', 'account status'],
  isPostingAccount: ['posting account', 'is posting account', 'allow posting', 'class', 'posting class'],
  showInReports: ['show in reports', 'show total', 'reporting'],
};
const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');

function editDistance(left: string, right: string) {
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let index = 1; index <= left.length; index++) {
    const current = [index];
    for (let other = 1; other <= right.length; other++) {
      current[other] = Math.min(current[other - 1] + 1, previous[other] + 1, previous[other - 1] + (left[index - 1] === right[other - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[right.length];
}

function headerScore(header: string, candidate: string) {
  const source = normalize(header);
  const target = normalize(candidate);
  if (!source || !target) return 0;
  if (source === target) return 1000;
  if (Math.min(source.length, target.length) >= 4 && (source.includes(target) || target.includes(source))) return 300 + Math.min(source.length, target.length);
  if (Math.min(source.length, target.length) >= 5 && editDistance(source, target) <= (Math.max(source.length, target.length) >= 8 ? 2 : 1)) return 400;
  return 0;
}

export function suggestChartAccountImportMapping(headers: string[]): (ChartAccountImportField | null)[] {
  const candidates = headers
    .flatMap((header, headerIndex) =>
      ChartAccountImportFields.map((field) => ({
        headerIndex,
        field,
        score: Math.max(...[field, ...aliases[field]].map((alias) => headerScore(header, alias))),
      })),
    )
    .filter((candidate) => candidate.score > 0)
    .sort((left, right) => right.score - left.score);
  const mapping: (ChartAccountImportField | null)[] = headers.map(() => null);
  const used = new Set<ChartAccountImportField>();
  for (const candidate of candidates) {
    if (mapping[candidate.headerIndex] || used.has(candidate.field)) continue;
    mapping[candidate.headerIndex] = candidate.field;
    used.add(candidate.field);
  }
  return mapping;
}

@Injectable()
export class ChartAccountImportAnalysisService {
  private readonly logger = new Logger(ChartAccountImportAnalysisService.name);
  constructor(
    private readonly core: CoreLookupService,
    private readonly config: ConfigService,
  ) {}

  async analyze(user: AuthUser, headers: string[]): Promise<AnalyzeChartAccountImportResponseDto> {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'COA', PermissionAction.CREATE, 'You do not have permission to import chart accounts.');
    const mapping = suggestChartAccountImportMapping(headers);
    const apiKey = this.config.get<string>('GEMINI_API_KEY')?.trim();
    if (!apiKey || mapping.every(Boolean)) return { assistance: 'rules', mapping };
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(8_000),
        body: JSON.stringify({
          systemInstruction: {
            parts: [
              {
                text: `Map chart of accounts import headers to exactly one of ${ChartAccountImportFields.join(', ')}, or null. Return a JSON array in header order. Source account codes are only used to match parent references; new codes are generated. Use null for uncertain or unrelated columns. Headers only are provided.`,
              },
            ],
          },
          contents: [{ role: 'user', parts: [{ text: JSON.stringify(headers) }] }],
          generationConfig: { temperature: 0, responseMimeType: 'application/json' },
        }),
      });
      if (!response.ok) return { assistance: 'rules', mapping };
      const payload = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      const raw = payload.candidates?.[0]?.content?.parts?.[0]?.text;
      const suggestions: unknown = raw ? JSON.parse(raw) : null;
      if (!Array.isArray(suggestions) || suggestions.length !== headers.length) return { assistance: 'rules', mapping };
      const used = new Set(mapping.filter((field): field is ChartAccountImportField => field !== null));
      return {
        assistance: 'ai',
        mapping: mapping.map((field, index) => {
          if (field) return field;
          const candidate = suggestions[index];
          if (
            typeof candidate !== 'string' ||
            !ChartAccountImportFields.includes(candidate as ChartAccountImportField) ||
            used.has(candidate as ChartAccountImportField)
          )
            return null;
          used.add(candidate as ChartAccountImportField);
          return candidate as ChartAccountImportField;
        }),
      };
    } catch (error) {
      this.logger.warn(`Chart account import AI mapping unavailable: ${error instanceof Error ? error.message : 'unknown error'}`);
      return { assistance: 'rules', mapping };
    }
  }
}
