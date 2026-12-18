import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import type { AnalyzeApproverSetupImportResponseDto, ApproverSetupImportField } from './dto/analyze-approver-setup-import.dto';

const fields: ApproverSetupImportField[] = ['approvers', 'condition', 'type', 'status', 'levelName', 'level', 'moduleScope', 'validUntil'];
const aliases: Record<ApproverSetupImportField, string[]> = {
  approvers: ['approver', 'approvers', 'approver name', 'approver names', 'user', 'users', 'user email', 'approver email'],
  condition: ['condition', 'approver condition', 'approval condition'],
  type: ['type', 'assignment type', 'approver type'],
  status: ['status', 'coverage status'],
  levelName: ['level name', 'level title', 'approval level name', 'stage name'],
  level: ['level', 'level number', 'sequence', 'order', 'stage'],
  moduleScope: ['module scope', 'module', 'module code', 'module name', 'scope'],
  validUntil: ['valid until', 'effective to', 'expiry date', 'expiration date', 'end date'],
};
const normalize = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

export function suggestApproverSetupImportHeaders(headers: string[]): (ApproverSetupImportField | null)[] {
  const mapping: (ApproverSetupImportField | null)[] = headers.map(() => null);
  for (const field of fields) {
    const index = headers.findIndex((header, position) => mapping[position] === null && aliases[field].some((alias) => normalize(alias) === normalize(header)));
    if (index >= 0) mapping[index] = field;
  }
  return mapping;
}

@Injectable()
export class ApproverSetupImportAnalysisService {
  private readonly logger = new Logger(ApproverSetupImportAnalysisService.name);

  constructor(
    private readonly core: CoreLookupService,
    private readonly config: ConfigService,
  ) {}

  async analyze(user: AuthUser, headers: string[]): Promise<AnalyzeApproverSetupImportResponseDto> {
    if (!user.companyId) throw new ForbiddenException('An active company context is required.');
    await this.core.assertCompanyAccess(user, user.companyId);
    const mapping = suggestApproverSetupImportHeaders(headers);
    const apiKey = this.config.get<string>('GEMINI_API_KEY')?.trim();
    if (!apiKey || mapping.every((field) => field !== null)) return { assistance: 'rules', mapping };
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(8_000),
        body: JSON.stringify({
          systemInstruction: {
            parts: [
              {
                text: 'Map each approver setup spreadsheet header to exactly one of approvers, condition, type, status, levelName, level, moduleScope, validUntil, or null. Approvers are existing company users by name or email; moduleScope is a module code or name. Return a JSON array in header order. Use null for uncertain or unrelated columns. Headers only are provided; do not invent fields.',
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
      const used = new Set(mapping.filter((field): field is ApproverSetupImportField => field !== null));
      const result = mapping.map((field, index) => {
        if (field) return field;
        const candidate = suggestions[index];
        if (typeof candidate !== 'string' || !fields.includes(candidate as ApproverSetupImportField) || used.has(candidate as ApproverSetupImportField))
          return null;
        used.add(candidate as ApproverSetupImportField);
        return candidate as ApproverSetupImportField;
      });
      return { assistance: 'ai', mapping: result };
    } catch (error) {
      this.logger.warn(`Approver setup import AI mapping unavailable: ${error instanceof Error ? error.message : 'unknown error'}`);
      return { assistance: 'rules', mapping };
    }
  }
}
