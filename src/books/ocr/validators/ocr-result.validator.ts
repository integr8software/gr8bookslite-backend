import { Injectable, Logger } from '@nestjs/common';
import type { NormalizedOcrData } from '../normalizers/ocr.normalizer';

export const ACCOUNTING_ROUNDING_TOLERANCE = 0.05;

@Injectable()
export class OcrResultValidator {
  private readonly logger = new Logger(OcrResultValidator.name);

  /**
   * Validates normalized OCR data for internal accounting consistency,
   * date validity, and numeric validity.
   *
   * STRICT GUARANTEE: Does not alter or mutate extracted values. Returns an
   * array of human-readable warning strings for review.
   */
  validate(data: NormalizedOcrData): string[] {
    const warnings: string[] = [];

    this.validateNumericFields(data, warnings);
    this.validateDateFields(data, warnings);
    this.validateAmountConsistency(data, warnings);
    this.validateLineItemConsistency(data, warnings);

    if (warnings.length > 0) {
      this.logger.debug(`Validation completed with ${warnings.length} warning(s): ${warnings.join(' | ')}`);
    }

    return warnings;
  }

  /**
   * Checks that numeric/currency fields contain parseable numbers.
   */
  private validateNumericFields(data: NormalizedOcrData, warnings: string[]): void {
    const numericKeys = ['subtotal', 'vatAmount', 'totalAmount', 'discount', 'amountDue'];

    for (const key of numericKeys) {
      const candidate = data.fieldCandidates[key]?.[0];
      if (!candidate || candidate.normalizedValue === '') continue;

      const numVal = typeof candidate.normalizedValue === 'number' ? candidate.normalizedValue : Number(candidate.normalizedValue);
      if (isNaN(numVal)) {
        warnings.push(`Field '${key}' has an unparseable numeric value: '${candidate.rawValue}'.`);
      }
    }
  }

  /**
   * Checks that extracted date strings represent valid dates.
   */
  private validateDateFields(data: NormalizedOcrData, warnings: string[]): void {
    const dateKeys = ['invoiceDate', 'receiptDate', 'checkDate', 'statementDate', 'deliveryDate', 'dueDate'];

    for (const key of dateKeys) {
      const candidate = data.fieldCandidates[key]?.[0];
      if (!candidate || !candidate.normalizedValue) continue;

      const strVal = String(candidate.normalizedValue).trim();
      const parsedTimestamp = Date.parse(strVal);

      if (isNaN(parsedTimestamp)) {
        warnings.push(`Date field '${key}' has an unparseable date value: '${candidate.rawValue}'.`);
      }
    }
  }

  /**
   * Validates arithmetic consistency between subtotal, tax/VAT, discount, and total:
   * | (subtotal + tax - discount) - total | <= 0.05
   */
  private validateAmountConsistency(data: NormalizedOcrData, warnings: string[]): void {
    const subtotal = this.getNumericFieldValue(data, 'subtotal');
    const totalAmount = this.getNumericFieldValue(data, 'totalAmount') ?? this.getNumericFieldValue(data, 'amountDue');
    const vatAmount = this.getNumericFieldValue(data, 'vatAmount') ?? 0;
    const discount = this.getNumericFieldValue(data, 'discount') ?? 0;

    // Only validate when both subtotal and totalAmount are present
    if (subtotal !== null && totalAmount !== null) {
      const expectedTotal = Math.round((subtotal + vatAmount - discount) * 100) / 100;
      const difference = Math.abs(expectedTotal - totalAmount);

      if (difference > ACCOUNTING_ROUNDING_TOLERANCE) {
        warnings.push(
          `Amount consistency discrepancy: Subtotal (${subtotal.toFixed(2)}) + Tax (${vatAmount.toFixed(2)}) - Discount (${discount.toFixed(2)}) = ${expectedTotal.toFixed(2)}, but Total Amount is ${totalAmount.toFixed(2)} (diff: ${difference.toFixed(2)}).`,
        );
      }
    }
  }

  /**
   * Validates arithmetic consistency for each line item:
   * | (quantity * unitPrice) - totalAmount | <= 0.05
   */
  private validateLineItemConsistency(data: NormalizedOcrData, warnings: string[]): void {
    for (const item of data.lineItems) {
      if (item.quantity !== undefined && item.unitPrice !== undefined && item.totalAmount !== undefined) {
        const expectedLineTotal = Math.round(item.quantity * item.unitPrice * 100) / 100;
        const diff = Math.abs(expectedLineTotal - item.totalAmount);

        if (diff > ACCOUNTING_ROUNDING_TOLERANCE) {
          warnings.push(
            `Line ${item.lineNumber} amount discrepancy: Qty (${item.quantity}) * Unit Price (${item.unitPrice.toFixed(2)}) = ${expectedLineTotal.toFixed(2)}, but line total is ${item.totalAmount.toFixed(2)} (diff: ${diff.toFixed(2)}).`,
          );
        }
      }
    }
  }

  private getNumericFieldValue(data: NormalizedOcrData, fieldKey: string): number | null {
    const candidate = data.fieldCandidates[fieldKey]?.[0];
    if (!candidate || candidate.normalizedValue === '' || candidate.normalizedValue === null || candidate.normalizedValue === undefined) {
      return null;
    }

    const val = typeof candidate.normalizedValue === 'number' ? candidate.normalizedValue : parseFloat(String(candidate.normalizedValue));
    return isNaN(val) ? null : val;
  }
}
