import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import type { AnalyzeDisbursementImportResponseDto, DisbursementImportField } from './dto/analyze-disbursement-import.dto';

const FIELDS: DisbursementImportField[] = ['disbursementType', 'party', 'amount', 'particulars', 'reference'];
const RECEIPT_FIELDS: DisbursementImportField[] = [...FIELDS, 'responsibilityCenter'];
const ALIASES: Record<DisbursementImportField, string[]> = {
  disbursementType: [
    'disbursement type',
    'disb type',
    'disburse type',
    'disbursement category',
    'expense category',
    'expense type',
    'exp type',
    'cost type',
    'charge type',
    'disbursement',
    'disb',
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
  reference: ['reference', 'ref', 'reference no', 'ref no', 'invoice', 'invoice no', 'document no'],
  responsibilityCenter: [
    'responsibility center',
    'responsibility centre',
    'resp center',
    'resp ctr',
    'cost center',
    'cost centre',
    'center',
    'centre',
    'rc code',
  ],
};
type ImportModuleCode = 'DV' | 'CV' | 'APV' | 'PCV' | 'OR' | 'CR' | 'AR' | 'PVR';
const isReceiptModule = (code: ImportModuleCode) => code === 'OR' || code === 'CR' || code === 'AR' || code === 'PVR';
const ACCOUNT_FIELDS: DisbursementImportField[] = ['disbursementType', 'amount', 'particulars'];
const ACCOUNT_ALIASES = [
  'account title',
  'acct title',
  'account name',
  'acct name',
  'account code',
  'acct code',
  'account no',
  'account number',
  'expense type',
];
const COLLECTION_ALIASES = [
  'collection type',
  'collection category',
  'receipt type',
  'receipt category',
  'collection',
  'coll type',
  'coll',
  'type',
  'category',
];
const RECEIPT_PARTY_ALIASES = [...ALIASES.party, 'payer name', 'payor name', 'customer', 'client'];
const RECEIPT_AMOUNT_ALIASES = [...ALIASES.amount, 'gross receipt', 'receipt amount', 'received amount', 'total received'];
const normalize = (value: string) =>
  value
    .normalize('NFKC')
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

export function suggestDisbursementVoucherImportHeaders(headers: string[], moduleCode: ImportModuleCode = 'DV'): (DisbursementImportField | null)[] {
  const mapping: (DisbursementImportField | null)[] = headers.map(() => null);
  for (const field of moduleCode === 'APV' ? ACCOUNT_FIELDS : isReceiptModule(moduleCode) ? RECEIPT_FIELDS : FIELDS) {
    const aliases =
      field === 'disbursementType' && moduleCode === 'APV'
        ? ACCOUNT_ALIASES
        : field === 'disbursementType' && isReceiptModule(moduleCode)
          ? COLLECTION_ALIASES
          : field === 'party' && isReceiptModule(moduleCode)
            ? RECEIPT_PARTY_ALIASES
            : field === 'amount' && isReceiptModule(moduleCode)
              ? RECEIPT_AMOUNT_ALIASES
              : ALIASES[field];
    const ranked = headers
      .map((header, index) => ({ index, value: Math.max(...aliases.map((alias) => score(header, alias))) }))
      .filter(({ index, value }) => mapping[index] === null && value > 0)
      .sort((left, right) => right.value - left.value || left.index - right.index);
    if (ranked[0]) mapping[ranked[0].index] = field;
  }
  return mapping;
}

@Injectable()
export class DisbursementVoucherImportAnalysisService {
  private readonly logger = new Logger(DisbursementVoucherImportAnalysisService.name);

  constructor(
    private readonly core: CoreLookupService,
    private readonly config: ConfigService,
  ) {}

  async analyze(user: AuthUser, headers: string[], moduleCode: ImportModuleCode = 'DV'): Promise<AnalyzeDisbursementImportResponseDto> {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, moduleCode, PermissionAction.CREATE, `You do not have permission to import ${moduleCode} vouchers.`);
    const mapping = suggestDisbursementVoucherImportHeaders(headers, moduleCode);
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
                text: isReceiptModule(moduleCode)
                  ? 'Map each receipt detail header to exactly one of disbursementType (Collection Type), party (Party Name), amount (Gross Receipt), particulars, reference, responsibilityCenter, or null. Accept clear abbreviations, related names, and close spelling variants. Name means party. Return a JSON array in header order. Use null for uncertain or unrelated columns. Headers only are provided; do not invent fields.'
                  : moduleCode === 'PCV'
                    ? 'Map each petty cash voucher detail header to exactly one of disbursementType, party (Supplier/Payee), particulars, amount, reference, or null. Accept abbreviations, related names, and close spelling variants. Return a JSON array in header order. Use null for uncertain columns.'
                    : moduleCode === 'APV'
                      ? 'Map each accounts payable detail import header to exactly one of disbursementType (Account Title or Code), amount, particulars, or null. Accept clear abbreviations, related names, and close spelling variants. Return a JSON array in header order. Use null for uncertain or unrelated columns. Headers only are provided; do not invent fields.'
                      : 'Map each cash or disbursement voucher import column header to exactly one of disbursementType, party, particulars, amount, reference, or null. Accept clear abbreviations, related names, and close spelling variants; Name means party. Return a JSON array in header order. Use null for uncertain or unrelated columns. Headers only are provided; do not invent fields.',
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
      const used = new Set(mapping.filter((field): field is DisbursementImportField => field !== null));
      const result = mapping.map((field, index) => {
        if (field) return field;
        const suggestion = suggestions[index];
        const allowedFields = moduleCode === 'APV' ? ACCOUNT_FIELDS : isReceiptModule(moduleCode) ? RECEIPT_FIELDS : FIELDS;
        if (typeof suggestion !== 'string' || !allowedFields.includes(suggestion as DisbursementImportField) || used.has(suggestion as DisbursementImportField))
          return null;
        used.add(suggestion as DisbursementImportField);
        return suggestion as DisbursementImportField;
      });
      return { assistance: 'ai', mapping: result };
    } catch (error) {
      this.logger.warn(`Disbursement import AI mapping unavailable: ${error instanceof Error ? error.message : 'unknown error'}`);
      return { assistance: 'rules', mapping };
    }
  }
}
