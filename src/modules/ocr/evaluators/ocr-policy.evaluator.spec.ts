import type { OcrModuleConfigResponseDto } from '../../system-administration/ocr-maintenance/dto/ocr-module-config-response.dto';
import type { NormalizedOcrData } from '../normalizers/ocr.normalizer';
import { OcrPolicyEvaluator } from './ocr-policy.evaluator';

describe('OcrPolicyEvaluator', () => {
  let evaluator: OcrPolicyEvaluator;

  const baseConfig: OcrModuleConfigResponseDto = {
    id: 'cfg-apv-1',
    companyId: 10,
    moduleCode: 'APV',
    moduleName: 'Accounts Payable Voucher',
    documentType: 'Supplier Invoice / Billing Statement',
    category: 'Accounts Payable',
    ocrEnabled: true,
    reviewPolicy: 'Always Require Review',
    defaultConfidenceThreshold: 85,
    extractLineItems: true,
    status: 'Active',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    updatedBy: 'Admin',
    fieldRules: [
      {
        id: 'r1',
        fieldKey: 'supplierName',
        label: 'Supplier Name',
        dataType: 'text',
        extractionEnabled: true,
        required: true,
        confidenceThreshold: 90,
        autoFill: true,
      },
      {
        id: 'r2',
        fieldKey: 'tin',
        label: 'Tax Identification Number (TIN)',
        dataType: 'tin',
        extractionEnabled: true,
        required: true,
        confidenceThreshold: 95,
        autoFill: true,
      },
      {
        id: 'r3',
        fieldKey: 'discount',
        label: 'Discount',
        dataType: 'currency',
        extractionEnabled: true,
        required: false,
        confidenceThreshold: 80,
        autoFill: true,
      },
      {
        id: 'r4',
        fieldKey: 'remarks',
        label: 'Remarks',
        dataType: 'text',
        extractionEnabled: false,
        required: false,
        confidenceThreshold: 70,
        autoFill: false,
      },
    ],
  };

  const fileMeta = {
    fileName: 'test-invoice.pdf',
    fileSizeBytes: 102400,
    mimeType: 'application/pdf',
  };

  beforeEach(() => {
    evaluator = new OcrPolicyEvaluator();
  });

  it('should mark fields meeting threshold as autoFillEligible and status SUCCESS', () => {
    const normalizedData: NormalizedOcrData = {
      pageCount: 1,
      lineItems: [],
      fieldCandidates: {
        supplierName: [{ fieldKey: 'supplierName', rawValue: 'Big Corp', normalizedValue: 'Big Corp', confidence: 95.0 }],
        tin: [{ fieldKey: 'tin', rawValue: '123-456-789-000', normalizedValue: '123-456-789-000', confidence: 98.0 }],
      },
    };

    const result = evaluator.evaluate(normalizedData, baseConfig, fileMeta);

    expect(result.status).toBe('SUCCESS');
    expect(result.overallConfidence).toBe(96.5); // (95 + 98) / 2
    expect(result.fields.supplierName.meetsThreshold).toBe(true);
    expect(result.fields.supplierName.autoFillEligible).toBe(true);
    expect(result.fields.tin.meetsThreshold).toBe(true);
    expect(result.fields.tin.autoFillEligible).toBe(true);
    expect(result.metadata.extractedFieldCount).toBe(2);
    expect(result.metadata.lowConfidenceFieldCount).toBe(0);
    expect(result.metadata.missingRequiredFieldCount).toBe(0);
    expect(result.reviewRequired).toBe(true); // 'Always Require Review'
  });

  it('should flag low confidence fields, not eligible for autoFill, and status WARNING', () => {
    const normalizedData: NormalizedOcrData = {
      pageCount: 1,
      lineItems: [],
      fieldCandidates: {
        supplierName: [
          { fieldKey: 'supplierName', rawValue: 'Big Corp', normalizedValue: 'Big Corp', confidence: 82.0 }, // Threshold is 90
        ],
        tin: [{ fieldKey: 'tin', rawValue: '123-456-789-000', normalizedValue: '123-456-789-000', confidence: 98.0 }],
      },
    };

    const result = evaluator.evaluate(normalizedData, baseConfig, fileMeta);

    expect(result.status).toBe('WARNING');
    expect(result.fields.supplierName.meetsThreshold).toBe(false);
    expect(result.fields.supplierName.autoFillEligible).toBe(false);
    expect(result.metadata.lowConfidenceFieldCount).toBe(1);
    expect(result.warnings.some((w) => w.includes('Supplier Name'))).toBe(true);
  });

  it('should report missing required fields as WARNING and increment missingRequiredFieldCount', () => {
    const normalizedData: NormalizedOcrData = {
      pageCount: 1,
      lineItems: [],
      fieldCandidates: {
        supplierName: [{ fieldKey: 'supplierName', rawValue: 'Big Corp', normalizedValue: 'Big Corp', confidence: 95.0 }],
        // TIN is required but missing
      },
    };

    const result = evaluator.evaluate(normalizedData, baseConfig, fileMeta);

    expect(result.status).toBe('WARNING');
    expect(result.fields.tin.value).toBeNull();
    expect(result.fields.tin.meetsThreshold).toBe(false);
    expect(result.fields.tin.autoFillEligible).toBe(false);
    expect(result.metadata.missingRequiredFieldCount).toBe(1);
    expect(result.warnings.some((w) => w.includes("Required field 'Tax Identification Number (TIN)'"))).toBe(true);
  });

  it('should respect "Review Low-Confidence Fields" review policy', () => {
    const configWithLowConfPolicy: OcrModuleConfigResponseDto = {
      ...baseConfig,
      reviewPolicy: 'Review Low-Confidence Fields',
    };

    // Case 1: All pass -> reviewRequired = false
    const goodData: NormalizedOcrData = {
      pageCount: 1,
      lineItems: [],
      fieldCandidates: {
        supplierName: [{ fieldKey: 'supplierName', rawValue: 'Big Corp', normalizedValue: 'Big Corp', confidence: 95.0 }],
        tin: [{ fieldKey: 'tin', rawValue: '123-456', normalizedValue: '123-456', confidence: 98.0 }],
      },
    };
    const goodResult = evaluator.evaluate(goodData, configWithLowConfPolicy, fileMeta);
    expect(goodResult.reviewRequired).toBe(false);

    // Case 2: One field below threshold -> reviewRequired = true
    const badData: NormalizedOcrData = {
      pageCount: 1,
      lineItems: [],
      fieldCandidates: {
        supplierName: [{ fieldKey: 'supplierName', rawValue: 'Big Corp', normalizedValue: 'Big Corp', confidence: 70.0 }],
        tin: [{ fieldKey: 'tin', rawValue: '123-456', normalizedValue: '123-456', confidence: 98.0 }],
      },
    };
    const badResult = evaluator.evaluate(badData, configWithLowConfPolicy, fileMeta);
    expect(badResult.reviewRequired).toBe(true);
  });

  it('should respect "Standard Review" review policy requiring review on low-confidence or missing fields', () => {
    const configWithStandardReview: OcrModuleConfigResponseDto = {
      ...baseConfig,
      reviewPolicy: 'Standard Review',
    };

    // Case 1: All pass -> reviewRequired = false
    const goodData: NormalizedOcrData = {
      pageCount: 1,
      lineItems: [],
      fieldCandidates: {
        supplierName: [{ fieldKey: 'supplierName', rawValue: 'Big Corp', normalizedValue: 'Big Corp', confidence: 95.0 }],
        tin: [{ fieldKey: 'tin', rawValue: '123-456', normalizedValue: '123-456', confidence: 98.0 }],
      },
    };
    const goodResult = evaluator.evaluate(goodData, configWithStandardReview, fileMeta);
    expect(goodResult.reviewRequired).toBe(false);

    // Case 2: One field below threshold -> reviewRequired = true
    const lowConfData: NormalizedOcrData = {
      pageCount: 1,
      lineItems: [],
      fieldCandidates: {
        supplierName: [{ fieldKey: 'supplierName', rawValue: 'Big Corp', normalizedValue: 'Big Corp', confidence: 70.0 }],
        tin: [{ fieldKey: 'tin', rawValue: '123-456', normalizedValue: '123-456', confidence: 98.0 }],
      },
    };
    const lowConfResult = evaluator.evaluate(lowConfData, configWithStandardReview, fileMeta);
    expect(lowConfResult.reviewRequired).toBe(true);

    // Case 3: Missing required field -> reviewRequired = true
    const missingData: NormalizedOcrData = {
      pageCount: 1,
      lineItems: [],
      fieldCandidates: {
        supplierName: [{ fieldKey: 'supplierName', rawValue: 'Big Corp', normalizedValue: 'Big Corp', confidence: 95.0 }],
      },
    };
    const missingResult = evaluator.evaluate(missingData, configWithStandardReview, fileMeta);
    expect(missingResult.reviewRequired).toBe(true);
  });

  it('should set status FAILED when no active fields were extracted', () => {
    const emptyData: NormalizedOcrData = {
      pageCount: 1,
      lineItems: [],
      fieldCandidates: {},
    };

    const result = evaluator.evaluate(emptyData, baseConfig, fileMeta);
    expect(result.status).toBe('FAILED');
    expect(result.success).toBe(false);
    expect(result.overallConfidence).toBe(0);
  });
});
