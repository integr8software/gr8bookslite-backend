import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PermissionAction } from '../../common/enums/permission-action.enum';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../common/utils/module-access.util';
import { ensureModuleAction } from '../../common/utils/module-permissions.util';
import { CoreLookupService } from '../../core/access/core-lookup.service';
import type { AnalyzeMasterImportHeadersDto } from './dto/analyze-master-import-headers.dto';
import { ImportHistoryModules, type ImportHistoryModuleKey } from './import-history.constants';

const ExtraModules = {
  'responsibility-centers': { code: 'RC', action: PermissionAction.CREATE },
  'cash-advance-types': { code: 'CATM', action: PermissionAction.CREATE },
  'employee-cash-advance-limit': { code: 'PM', action: PermissionAction.UPDATE },
} as const;

const normalize = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const hasControlCharacter = (value: string) =>
  Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code <= 31 || code === 127;
  });

export function suggestMasterImportHeaders(headers: string[], fields: string[]): (string | null)[] {
  const used = new Set<string>();
  return headers.map((header) => {
    const match = fields.find((field) => !used.has(field) && normalize(header) === normalize(field));
    if (match) used.add(match);
    return match ?? null;
  });
}

@Injectable()
export class MasterImportHeaderAnalysisService {
  private readonly logger = new Logger(MasterImportHeaderAnalysisService.name);

  constructor(
    private readonly core: CoreLookupService,
    private readonly config: ConfigService,
  ) {}

  async analyze(user: AuthUser, dto: AnalyzeMasterImportHeadersDto) {
    const extra = ExtraModules[dto.moduleKey as keyof typeof ExtraModules];
    const history = ImportHistoryModules[dto.moduleKey as ImportHistoryModuleKey];
    if (!extra && !history) throw new BadRequestException('Unknown master data import module.');
    if (
      !dto.headers?.length ||
      !dto.fields?.length ||
      dto.headers.length > 100 ||
      dto.fields.length > 100 ||
      dto.headers.some((header) => typeof header !== 'string' || header.length > 120) ||
      dto.fields.some((field) => typeof field !== 'string' || field.length > 120 || hasControlCharacter(field)) ||
      new Set(dto.fields).size !== dto.fields.length
    )
      throw new BadRequestException('Provide valid headers and destination fields.');

    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(
      user,
      companyId,
      extra?.code ?? history.code,
      extra?.action ?? PermissionAction.CREATE,
      'You do not have permission to import these records.',
    );

    const mapping = suggestMasterImportHeaders(dto.headers, dto.fields);
    const apiKey = this.config.get<string>('GEMINI_API_KEY')?.trim();
    if (!apiKey || mapping.every(Boolean)) return { assistance: 'rules' as const, mapping };

    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(8_000),
        body: JSON.stringify({
          systemInstruction: {
            parts: [
              {
                text: 'Map each spreadsheet header to exactly one allowed destination field or null. Return a JSON array in header order. Use null for uncertain or unrelated headers. Do not invent values. Only headers are provided.',
              },
            ],
          },
          contents: [{ role: 'user', parts: [{ text: JSON.stringify({ module: dto.moduleKey, headers: dto.headers, allowedFields: dto.fields }) }] }],
          generationConfig: { temperature: 0, responseMimeType: 'application/json' },
        }),
      });
      if (!response.ok) return { assistance: 'rules' as const, mapping };
      const payload = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      const raw = payload.candidates?.[0]?.content?.parts?.[0]?.text;
      const suggestions: unknown = raw ? JSON.parse(raw) : null;
      if (!Array.isArray(suggestions) || suggestions.length !== dto.headers.length) return { assistance: 'rules' as const, mapping };
      const used = new Set(mapping.filter((field): field is string => field !== null));
      return {
        assistance: 'ai' as const,
        mapping: mapping.map((field, index) => {
          if (field) return field;
          const suggestion = suggestions[index];
          if (typeof suggestion !== 'string' || !dto.fields.includes(suggestion) || used.has(suggestion)) return null;
          used.add(suggestion);
          return suggestion;
        }),
      };
    } catch (error) {
      this.logger.warn(`Master import header mapping unavailable: ${error instanceof Error ? error.message : 'unknown error'}`);
      return { assistance: 'rules' as const, mapping };
    }
  }
}
