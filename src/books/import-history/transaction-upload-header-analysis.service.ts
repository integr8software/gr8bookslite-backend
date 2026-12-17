import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PermissionAction } from '../../common/enums/permission-action.enum';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../common/utils/module-access.util';
import { ensureModuleAction } from '../../common/utils/module-permissions.util';
import { CoreLookupService } from '../../core/access/core-lookup.service';
import type { AnalyzeTransactionUploadHeadersDto } from './dto/analyze-transaction-upload-headers.dto';

const normalize = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');

export function suggestTransactionUploadHeaders(headers: string[], fields: string[]): (string | null)[] {
  const used = new Set<string>();
  return headers.map((header) => {
    const input = normalize(header);
    const match = input && fields.find((field) => !used.has(field) && normalize(field).replaceAll(' ', '') === input.replaceAll(' ', ''));
    if (match) used.add(match);
    return match || null;
  });
}

@Injectable()
export class TransactionUploadHeaderAnalysisService {
  private readonly logger = new Logger(TransactionUploadHeaderAnalysisService.name);

  constructor(
    private readonly core: CoreLookupService,
    private readonly config: ConfigService,
  ) {}

  async analyze(user: AuthUser, dto: AnalyzeTransactionUploadHeadersDto) {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'TU', PermissionAction.CREATE, 'You do not have permission to upload transactions.');
    if (
      !dto.headers?.length ||
      !dto.fields?.length ||
      dto.headers.length > 100 ||
      dto.fields.length > 100 ||
      dto.headers.some((header) => typeof header !== 'string' || header.length > 120) ||
      dto.fields.some((field) => typeof field !== 'string' || field.length > 120 || !/^[\w .-]+$/.test(field)) ||
      new Set(dto.fields).size !== dto.fields.length
    ) {
      throw new BadRequestException('Provide valid upload headers and allowed fields.');
    }
    const mapping = suggestTransactionUploadHeaders(dto.headers, dto.fields);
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
                text: 'Map each uploaded transaction column header to one allowed field or null. Use only the allowed fields. Return a JSON array in header order. Use null for uncertain or unrelated headers. Do not invent fields or values.',
              },
            ],
          },
          contents: [{ role: 'user', parts: [{ text: JSON.stringify({ moduleCode: dto.moduleCode, headers: dto.headers, allowedFields: dto.fields }) }] }],
          generationConfig: { temperature: 0, responseMimeType: 'application/json' },
        }),
      });
      if (!response.ok) return { assistance: 'rules' as const, mapping };
      const payload = (await response.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      const raw = payload.candidates?.[0]?.content?.parts?.[0]?.text;
      const suggestions: unknown = raw ? JSON.parse(raw) : null;
      if (!Array.isArray(suggestions) || suggestions.length !== dto.headers.length) return { assistance: 'rules' as const, mapping };
      const used = new Set(mapping.filter((field): field is string => field !== null));
      const result = mapping.map((field, index) => {
        if (field) return field;
        const suggestion = suggestions[index];
        if (typeof suggestion !== 'string' || !dto.fields.includes(suggestion) || used.has(suggestion)) return null;
        used.add(suggestion);
        return suggestion;
      });
      return { assistance: 'ai' as const, mapping: result };
    } catch (error) {
      this.logger.warn(`Transaction upload AI mapping unavailable: ${error instanceof Error ? error.message : 'unknown error'}`);
      return { assistance: 'rules' as const, mapping };
    }
  }
}
