import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PermissionAction } from '../../../common/enums/permission-action.enum';
import type { AuthUser } from '../../../common/interfaces/auth-user.interface';
import { getActiveCompanyId } from '../../../common/utils/module-access.util';
import { ensureModuleAction } from '../../../common/utils/module-permissions.util';
import { CoreLookupService } from '../../../core/access/core-lookup.service';
import type { AnalyzePurchaseRequestImportResponseDto, PurchaseRequestImportField } from './dto/analyze-purchase-request-import-response.dto';

const fields: PurchaseRequestImportField[] = ['itemCode', 'barcode', 'description', 'uom', 'quantity', 'lotNo', 'cost', 'responsibilityCenter'];
const aliases: Record<PurchaseRequestImportField, string[]> = {
  itemCode: ['item code', 'code', 'sku', 'product code', 'stock code'],
  barcode: ['barcode', 'upc', 'ean'],
  description: ['description', 'item', 'item name', 'product', 'product name', 'particulars', 'details', 'name'],
  uom: ['uom', 'unit', 'unit of measure'],
  quantity: ['qty', 'quantity', 'order qty'],
  lotNo: ['lot', 'lot no', 'batch', 'batch no'],
  cost: ['cost', 'estimated cost', 'unit cost', 'price', 'unit price', 'rate'],
  responsibilityCenter: ['responsibility center', 'department', 'cost center', 'dept'],
};
const normalize = (value: string) =>
  value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

export function suggestPurchaseRequestImportHeaders(headers: string[]): (PurchaseRequestImportField | null)[] {
  const mapping: (PurchaseRequestImportField | null)[] = headers.map(() => null);
  for (const field of fields) {
    const index = headers.findIndex((header, position) => mapping[position] === null && aliases[field].some((alias) => normalize(alias) === normalize(header)));
    if (index >= 0) mapping[index] = field;
  }
  return mapping;
}

@Injectable()
export class PurchaseRequestImportAnalysisService {
  private readonly logger = new Logger(PurchaseRequestImportAnalysisService.name);

  constructor(
    private readonly core: CoreLookupService,
    private readonly config: ConfigService,
  ) {}

  async analyze(user: AuthUser, headers: string[]): Promise<AnalyzePurchaseRequestImportResponseDto> {
    const companyId = getActiveCompanyId(user);
    await this.core.assertCompanyAccess(user, companyId);
    ensureModuleAction(user, companyId, 'PR', PermissionAction.CREATE, 'You do not have permission to import purchase request details.');
    const mapping = suggestPurchaseRequestImportHeaders(headers);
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
                text: 'Map each purchase request spreadsheet header to exactly one of itemCode, barcode, description, uom, quantity, lotNo, cost, responsibilityCenter, or null. Cost is a unit cost, not total amount. Return a JSON array in header order. Use null for uncertain or unrelated columns. Headers only are provided; do not invent fields.',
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
      const used = new Set(mapping.filter((field): field is PurchaseRequestImportField => field !== null));
      const result = mapping.map((field, index) => {
        if (field) return field;
        const candidate = suggestions[index];
        if (typeof candidate !== 'string' || !fields.includes(candidate as PurchaseRequestImportField) || used.has(candidate as PurchaseRequestImportField))
          return null;
        used.add(candidate as PurchaseRequestImportField);
        return candidate as PurchaseRequestImportField;
      });
      return { assistance: 'ai', mapping: result };
    } catch (error) {
      this.logger.warn(`Purchase request import AI mapping unavailable: ${error instanceof Error ? error.message : 'unknown error'}`);
      return { assistance: 'rules', mapping };
    }
  }
}
