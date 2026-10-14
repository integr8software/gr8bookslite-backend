import { OcrResultValidator } from './ocr-result.validator';
import type { NormalizedOcrData } from '../normalizers/ocr.normalizer';

describe('OcrResultValidator', () => {
  let validator: OcrResultValidator;

  beforeEach(() => {
    validator = new OcrResultValidator();
  });

  const createBaseData = (overrides: Partial<NormalizedOcrData> = {}): NormalizedOcrData => ({
    fieldCandidates: {},
    lineItems: [],
    pageCount: 1,
    ...overrides,
  });

  it('should pass without warnings for consistent subtotal + tax = total', () => {
    const data = createBaseData({
      fieldCandidates: {
        subtotal: [{ fieldKey: 'subtotal', rawValue: '1000.00', normalizedValue: 1000.0, confidence: 95 }],
        vatAmount: [{ fieldKey: 'vatAmount', rawValue: '120.00', normalizedValue: 120.0, confidence: 92 }],
        totalAmount: [{ fieldKey: 'totalAmount', rawValue: '1120.00', normalizedValue: 1120.0, confidence: 99 }],
      },
    });

    const warnings = validator.validate(data);
    expect(warnings).toHaveLength(0);
  });

  it('should correctly handle discount in amount consistency equation: subtotal + tax - discount = total', () => {
    const data = createBaseData({
      fieldCandidates: {
        subtotal: [{ fieldKey: 'subtotal', rawValue: '2000.00', normalizedValue: 2000.0, confidence: 95 }],
        vatAmount: [{ fieldKey: 'vatAmount', rawValue: '240.00', normalizedValue: 240.0, confidence: 90 }],
        discount: [{ fieldKey: 'discount', rawValue: '100.00', normalizedValue: 100.0, confidence: 85 }],
        totalAmount: [{ fieldKey: 'totalAmount', rawValue: '2140.00', normalizedValue: 2140.0, confidence: 99 }],
      },
    });

    const warnings = validator.validate(data);
    expect(warnings).toHaveLength(0);
  });

  it('should tolerate minor rounding differences within tolerance (<= 0.05)', () => {
    // 2053.97 + 246.48 = 2300.45. If total is 2300.48 (diff: 0.03), it should be tolerated
    const data = createBaseData({
      fieldCandidates: {
        subtotal: [{ fieldKey: 'subtotal', rawValue: '2053.97', normalizedValue: 2053.97, confidence: 90 }],
        vatAmount: [{ fieldKey: 'vatAmount', rawValue: '246.48', normalizedValue: 246.48, confidence: 90 }],
        totalAmount: [{ fieldKey: 'totalAmount', rawValue: '2300.48', normalizedValue: 2300.48, confidence: 95 }],
      },
    });

    const warnings = validator.validate(data);
    expect(warnings).toHaveLength(0);
  });

  it('should emit a warning when total amount is arithmetically inconsistent with subtotal and tax', () => {
    const data = createBaseData({
      fieldCandidates: {
        subtotal: [{ fieldKey: 'subtotal', rawValue: '2053.97', normalizedValue: 2053.97, confidence: 90 }],
        vatAmount: [{ fieldKey: 'vatAmount', rawValue: '246.48', normalizedValue: 246.48, confidence: 90 }],
        totalAmount: [{ fieldKey: 'totalAmount', rawValue: '2800.45', normalizedValue: 2800.45, confidence: 95 }],
      },
    });

    const warnings = validator.validate(data);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('Amount consistency discrepancy');
    expect(warnings[0]).toContain('Subtotal (2053.97)');
    expect(warnings[0]).toContain('Tax (246.48)');
    expect(warnings[0]).toContain('Total Amount is 2800.45');
  });

  it('should not crash or emit amount discrepancy when subtotal is missing', () => {
    const data = createBaseData({
      fieldCandidates: {
        vatAmount: [{ fieldKey: 'vatAmount', rawValue: '192.86', normalizedValue: 192.86, confidence: 90 }],
        totalAmount: [{ fieldKey: 'totalAmount', rawValue: '1800.02', normalizedValue: 1800.02, confidence: 85 }],
      },
    });

    const warnings = validator.validate(data);
    expect(warnings).toHaveLength(0);
  });

  it('should emit a warning for unparseable numeric values', () => {
    const data = createBaseData({
      fieldCandidates: {
        totalAmount: [{ fieldKey: 'totalAmount', rawValue: 'INVALID_AMOUNT', normalizedValue: 'INVALID_AMOUNT', confidence: 60 }],
      },
    });

    const warnings = validator.validate(data);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("Field 'totalAmount' has an unparseable numeric value: 'INVALID_AMOUNT'");
  });

  it('should pass valid date strings and emit warning for invalid date values', () => {
    const validDateData = createBaseData({
      fieldCandidates: {
        invoiceDate: [{ fieldKey: 'invoiceDate', rawValue: '2026-09-15', normalizedValue: '2026-09-15', confidence: 98 }],
      },
    });

    expect(validator.validate(validDateData)).toHaveLength(0);

    const invalidDateData = createBaseData({
      fieldCandidates: {
        invoiceDate: [{ fieldKey: 'invoiceDate', rawValue: 'NOT-A-REAL-DATE', normalizedValue: 'NOT-A-REAL-DATE', confidence: 50 }],
      },
    });

    const warnings = validator.validate(invalidDateData);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("Date field 'invoiceDate' has an unparseable date value: 'NOT-A-REAL-DATE'");
  });

  it('should validate line item arithmetic consistency: quantity * unitPrice = totalAmount', () => {
    const validData = createBaseData({
      lineItems: [{ lineNumber: 1, itemDescription: 'Bond Paper', quantity: 10, unitPrice: 250.0, totalAmount: 2500.0, confidence: 95 }],
    });

    expect(validator.validate(validData)).toHaveLength(0);

    const inconsistentData = createBaseData({
      lineItems: [{ lineNumber: 1, itemDescription: 'Bond Paper', quantity: 10, unitPrice: 250.0, totalAmount: 3000.0, confidence: 95 }],
    });

    const warnings = validator.validate(inconsistentData);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('Line 1 amount discrepancy');
    expect(warnings[0]).toContain('Qty (10) * Unit Price (250.00) = 2500.00');
    expect(warnings[0]).toContain('line total is 3000.00');
  });

  it('should strictly never mutate or alter input normalized data values', () => {
    const data = createBaseData({
      fieldCandidates: {
        subtotal: [{ fieldKey: 'subtotal', rawValue: '2053.97', normalizedValue: 2053.97, confidence: 90 }],
        vatAmount: [{ fieldKey: 'vatAmount', rawValue: '246.48', normalizedValue: 246.48, confidence: 90 }],
        totalAmount: [{ fieldKey: 'totalAmount', rawValue: '2800.45', normalizedValue: 2800.45, confidence: 95 }],
      },
      lineItems: [{ lineNumber: 1, itemDescription: 'Item 1', quantity: 2, unitPrice: 50, totalAmount: 200, confidence: 80 }],
    });

    const snapshot = JSON.stringify(data);
    validator.validate(data);
    expect(JSON.stringify(data)).toBe(snapshot);
  });
});
