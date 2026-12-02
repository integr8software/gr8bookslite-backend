import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import type { AnalyzeJournalVoucherImportResponseDto, JournalVoucherImportField } from './dto/analyze-journal-voucher-import.dto';

const fields: JournalVoucherImportField[] = ['disbursementType', 'party', 'particulars', 'amount'];
const aliases: Record<JournalVoucherImportField, string[]> = {
  disbursementType: [
    'disbursement type',
    'disb type',
    'disburse type',
    'disbursement category',
    'expense category',
    'cost type',
    'charge type',
    'disbursement',
    'disb',
    'expense type',
    'exp type',
    'type',
    'category',
    'account title',
  ],
  party: [
    'party name',
    'party nm',
    'pty name',
    'customer name',
    'client name',
    'employee name',
    'full name',
    'contact name',
    'party',
    'name',
    'supplier name',
    'supplier',
    'vendor name',
    'vendor',
    'payee name',
    'payee',
    'party code',
  ],
  particulars: ['particulars', 'particular', 'partic', 'description', 'desc', 'details', 'detail', 'narration', 'purpose', 'note', 'memo', 'remarks'],
  amount: ['gross amount', 'gross amt', 'total amount', 'line amount', 'amount paid', 'amount', 'amt', 'debit', 'value'],
};
const normalize = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');

function editDistance(left: string, right: string): number {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let index = 1; index <= left.length; index++) {
    let diagonal = previous[0];
    previous[0] = index;
    for (let offset = 1; offset <= right.length; offset++) {
      const above = previous[offset];
      previous[offset] = Math.min(previous[offset] + 1, previous[offset - 1] + 1, diagonal + (left[index - 1] === right[offset - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return previous[right.length];
}

function score(header: string, alias: string): number {
  const input = normalize(header);
  const candidate = normalize(alias);
  if (!input || !candidate) return 0;
  if (input === candidate || input.replace(/ /g, '') === candidate.replace(/ /g, '')) return 100;
  const words = input.split(' ');
  const aliasWords = candidate.split(' ');
  if (words.length === aliasWords.length && words.every((word, index) => word.length >= 2 && aliasWords[index].startsWith(word))) return 80;
  if (aliasWords.length > 1 && words.some((_, start) => aliasWords.every((word, offset) => words[start + offset] === word))) return 65;
  if ((candidate === 'amount' || candidate === 'amt') && words.includes(candidate)) return 60;
  if (
    words.length === aliasWords.length &&
    words.every((word, index) => word.length >= 3 && aliasWords[index].length >= 3 && editDistance(word, aliasWords[index]) <= 1)
  )
    return 55;
  if (candidate.length >= 6 && input.length >= 5 && editDistance(input, candidate) <= 1) return 50;
  return 0;
}

export function suggestJournalVoucherImportHeaders(headers: string[]): (JournalVoucherImportField | null)[] {
  const mapping: (JournalVoucherImportField | null)[] = headers.map(() => null);
  for (const field of fields) {
    const ranked = headers
      .map((header, index) => ({ index, value: Math.max(...aliases[field].map((alias) => score(header, alias))) }))
      .filter(({ index, value }) => mapping[index] === null && value > 0)
      .sort((left, right) => right.value - left.value || left.index - right.index);
    if (ranked[0]) mapping[ranked[0].index] = field;
  }
  return mapping;
}

@Injectable()
export class JournalVoucherImportAnalysisService {
  private readonly logger = new Logger(JournalVoucherImportAnalysisService.name);

  constructor(
    private readonly core: CoreLookupService,
    private readonly config: ConfigService,
  ) {}

  async analyze(user: AuthUser, headers: string[]): Promise<AnalyzeJournalVoucherImportResponseDto> {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'JV', PermissionAction.CREATE, 'You do not have permission to import journal vouchers.');

    const mapping = suggestJournalVoucherImportHeaders(headers);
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
                text: 'Map each journal voucher import header to exactly one of disbursementType, party, particulars, amount, or null. Disbursement Type means a named DISBURSEMENT maintenance type, not a chart account title or code. Accept clear abbreviations and close header names. Return a JSON array in header order. Use null for uncertain or unrelated columns. Headers only are provided; do not invent fields.',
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
      const used = new Set(mapping.filter((field): field is JournalVoucherImportField => field !== null));
      const result = mapping.map((field, index) => {
        if (field) return field;
        const candidate = suggestions[index];
        if (typeof candidate !== 'string' || !fields.includes(candidate as JournalVoucherImportField) || used.has(candidate as JournalVoucherImportField))
          return null;
        used.add(candidate as JournalVoucherImportField);
        return candidate as JournalVoucherImportField;
      });
      return { assistance: 'ai', mapping: result };
    } catch (error) {
      this.logger.warn(`Journal voucher import AI mapping unavailable: ${error instanceof Error ? error.message : 'unknown error'}`);
      return { assistance: 'rules', mapping };
    }
  }
}
