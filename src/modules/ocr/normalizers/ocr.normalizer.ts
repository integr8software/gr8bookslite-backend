import type { AnalyzeExpenseCommandOutput, ExpenseField, LineItemFields } from '@aws-sdk/client-textract';
import { Injectable } from '@nestjs/common';
import type { OcrModuleConfigResponseDto } from '../../system-administration/ocr-maintenance/dto/ocr-module-config-response.dto';
import type { ExtractedLineItemDto } from '../dto/ocr-result.dto';

export interface NormalizedFieldCandidate {
  fieldKey: string;
  rawValue: string;
  normalizedValue: string | number;
  confidence: number;
}

export interface NormalizedOcrData {
  fieldCandidates: Record<string, NormalizedFieldCandidate[]>;
  lineItems: ExtractedLineItemDto[];
  pageCount: number;
}

@Injectable()
export class OcrNormalizer {
  /**
   * Normalizes raw AWS Textract AnalyzeExpenseCommandOutput into Gr8Books domain fields
   * based on the module configuration rules.
   */
  normalize(textractOutput: AnalyzeExpenseCommandOutput, config: OcrModuleConfigResponseDto): NormalizedOcrData {
    const expenseDoc = textractOutput.ExpenseDocuments?.[0];
    const pageCount = textractOutput.DocumentMetadata?.Pages ?? 1;

    const candidatesMap: Record<string, NormalizedFieldCandidate[]> = {};
    const moduleCode = config.moduleCode.toUpperCase();

    // Map summary fields
    const summaryFields = expenseDoc?.SummaryFields ?? [];
    for (const field of summaryFields) {
      const fieldKey = this.resolveSummaryFieldKey(field, moduleCode);
      if (!fieldKey) continue;

      const rawText = field.ValueDetection?.Text?.trim();
      const confidence = field.ValueDetection?.Confidence ?? 0;

      if (!rawText) continue;

      // Find rule to determine data type
      const rule = config.fieldRules.find((r) => r.fieldKey === fieldKey);
      const dataType = rule?.dataType ?? 'text';
      const normalizedVal = this.normalizeValue(rawText, dataType);

      if (!candidatesMap[fieldKey]) {
        candidatesMap[fieldKey] = [];
      }

      candidatesMap[fieldKey].push({
        fieldKey,
        rawValue: rawText,
        normalizedValue: normalizedVal,
        confidence: Math.round(confidence * 10) / 10,
      });
    }

    // Sort candidates by confidence descending
    for (const key of Object.keys(candidatesMap)) {
      candidatesMap[key].sort((a, b) => b.confidence - a.confidence);
    }

    // Extract line items if enabled
    const lineItems: ExtractedLineItemDto[] = [];
    if (config.extractLineItems && expenseDoc?.LineItemGroups) {
      let lineCounter = 1;
      for (const group of expenseDoc.LineItemGroups) {
        for (const line of group.LineItems ?? []) {
          const parsedLine = this.normalizeLineItem(line, lineCounter);
          if (parsedLine) {
            lineItems.push(parsedLine);
            lineCounter++;
          }
        }
      }
    }

    return {
      fieldCandidates: candidatesMap,
      lineItems,
      pageCount,
    };
  }

  /**
   * Resolves a Textract SummaryField to a Gr8Books fieldKey for the given moduleCode.
   */
  private resolveSummaryFieldKey(field: ExpenseField, moduleCode: string): string | null {
    const typeText = field.Type?.Text?.toUpperCase() ?? '';
    const labelText = field.LabelDetection?.Text?.toLowerCase().trim() ?? '';

    // Direct type matching
    switch (typeText) {
      case 'INVOICE_RECEIPT_ID':
        if (moduleCode === 'APV' || moduleCode === 'SI') return 'invoiceNumber';
        if (moduleCode === 'PCV' || moduleCode === 'CV') return 'receiptNumber';
        if (moduleCode === 'GR') return 'drNumber';
        if (moduleCode === 'RFP') return 'statementNumber';
        return null;

      case 'INVOICE_RECEIPT_DATE':
        if (moduleCode === 'APV' || moduleCode === 'SI') return 'invoiceDate';
        if (moduleCode === 'PCV' || moduleCode === 'CV') return 'receiptDate';
        if (moduleCode === 'GR') return 'deliveryDate';
        if (moduleCode === 'RFP') return 'statementDate';
        if (moduleCode === 'PR') return 'prDate';
        if (moduleCode === 'PO') return 'documentDate';
        return null;

      case 'DUE_DATE':
        if (moduleCode === 'RFP') return 'dueDate';
        if (moduleCode === 'PO') return 'deliveryDate';
        return null;

      case 'TAX_PAYER_ID':
      case 'VENDOR_VAT_NUMBER':
      case 'TAX_ID':
        return 'tin';

      case 'VENDOR_NAME':
        if (moduleCode === 'APV' || moduleCode === 'GR' || moduleCode === 'PR' || moduleCode === 'PO') return 'supplierName';
        if (moduleCode === 'PCV' || moduleCode === 'CV') return 'merchantName';
        if (moduleCode === 'RFP') return 'payeeName';
        return null;

      case 'RECEIVER_NAME':
      case 'CUSTOMER_NAME':
        if (moduleCode === 'SI') return 'customerName';
        if (moduleCode === 'GR') return 'receivedBy';
        return null;

      case 'NAME':
        if (moduleCode === 'SI') return 'customerName';
        if (labelText.includes('vendor') || labelText.includes('supplier') || labelText.includes('payee') || labelText.includes('merchant')) {
          if (moduleCode === 'APV' || moduleCode === 'GR' || moduleCode === 'PR' || moduleCode === 'PO') return 'supplierName';
          if (moduleCode === 'PCV' || moduleCode === 'CV') return 'merchantName';
          if (moduleCode === 'RFP') return 'payeeName';
        }
        return null;

      case 'SUBTOTAL':
        if (moduleCode === 'APV' || moduleCode === 'PO') return 'subtotal';
        return null;

      case 'TAX':
      case 'VAT':
        if (moduleCode === 'APV' || moduleCode === 'PO') return 'vatAmount';
        return null;

      case 'DISCOUNT':
        if (moduleCode === 'APV') return 'discount';
        if (moduleCode === 'PO') return 'discountAmount';
        return null;

      case 'TOTAL':
        if (moduleCode === 'APV' || moduleCode === 'PCV' || moduleCode === 'CV' || moduleCode === 'SI' || moduleCode === 'PR' || moduleCode === 'PO') return 'totalAmount';
        if (moduleCode === 'RFP') return 'amountDue';
        return null;

      case 'PO_NUMBER':
        if (moduleCode === 'GR') return 'poNumber';
        return null;
    }

    // Fallback: LabelDetection matching when Type is OTHER or unrecognized
    if (labelText) {
      if (labelText.includes('tin') || labelText.includes('tax identification')) {
        return 'tin';
      }
      if (labelText.includes('po') || labelText.includes('purchase order')) {
        if (moduleCode === 'GR') return 'poNumber';
      }
      if (labelText.includes('dr') || labelText.includes('delivery receipt')) {
        if (moduleCode === 'GR') return 'drNumber';
      }
      if (labelText.includes('received by') || labelText.includes('received:')) {
        if (moduleCode === 'GR') return 'receivedBy';
      }
      if (labelText.includes('remarks') || labelText.includes('notes') || labelText.includes('instruction')) {
        if (moduleCode === 'APV' || moduleCode === 'PR' || moduleCode === 'PO') return 'remarks';
      }
      if (labelText.includes('particulars')) {
        if (moduleCode === 'RFP') return 'particulars';
        if (moduleCode === 'CV') return 'description';
      }
      if (labelText.includes('description') || labelText.includes('expense')) {
        if (moduleCode === 'PCV' || moduleCode === 'CV') return 'description';
      }
    }

    return null;
  }

  /**
   * Normalizes raw field text into typed representation (currency, number, date, tin, text).
   */
  private normalizeValue(raw: string, dataType: string): string | number {
    const trimmed = raw.trim();

    if (dataType === 'currency' || dataType === 'number') {
      // Remove currency symbols (₱, $, PHP, USD), commas, and spaces
      const cleaned = trimmed.replace(/[^0-9.-]+/g, '');
      const parsed = parseFloat(cleaned);
      if (!isNaN(parsed)) {
        return Math.round(parsed * 100) / 100;
      }
      return trimmed;
    }

    if (dataType === 'tin') {
      // Clean up common TIN formats, preserving standard hyphenation if present
      return trimmed.replace(/\s+/g, '');
    }

    return trimmed;
  }

  /**
   * Extracts a structured line item from a Textract LineItem.
   */
  private normalizeLineItem(line: LineItemFields, sequence: number): ExtractedLineItemDto | null {
    const fields = line.LineItemExpenseFields ?? [];
    if (fields.length === 0) return null;

    let itemDescription: string | undefined;
    let quantity: number | undefined;
    let unitPrice: number | undefined;
    let totalAmount: number | undefined;
    let totalConfidence = 0;
    let count = 0;

    for (const field of fields) {
      const type = field.Type?.Text?.toUpperCase() ?? '';
      const text = field.ValueDetection?.Text?.trim();
      const conf = field.ValueDetection?.Confidence ?? 0;

      if (!text) continue;

      totalConfidence += conf;
      count++;

      if (type === 'ITEM' || type === 'EXPENSE_ROW' || type === 'DESCRIPTION') {
        itemDescription = text;
      } else if (type === 'QUANTITY') {
        const parsedQty = parseFloat(text.replace(/[^0-9.-]+/g, ''));
        if (!isNaN(parsedQty)) quantity = parsedQty;
      } else if (type === 'UNIT_PRICE') {
        const parsedPrice = parseFloat(text.replace(/[^0-9.-]+/g, ''));
        if (!isNaN(parsedPrice)) unitPrice = Math.round(parsedPrice * 100) / 100;
      } else if (type === 'PRICE') {
        const parsedTotal = parseFloat(text.replace(/[^0-9.-]+/g, ''));
        if (!isNaN(parsedTotal)) totalAmount = Math.round(parsedTotal * 100) / 100;
      }
    }

    // Skip lines with no discernable information
    if (!itemDescription && totalAmount === undefined && unitPrice === undefined) {
      return null;
    }

    const averageConfidence = count > 0 ? Math.round((totalConfidence / count) * 10) / 10 : 0;

    return {
      lineNumber: sequence,
      itemDescription,
      quantity,
      unitPrice,
      totalAmount,
      confidence: averageConfidence,
    };
  }
}
