import type { OcrModuleConfig } from '#gr8neo/prisma/books';
import { mapOcrModuleConfig } from './ocr-maintenance.mapper';
import type { OcrFieldRuleDto } from '../dto/save-ocr-module-config.dto';
import { SystemDefaultOcrModuleConfigs } from '../defaults/ocr-maintenance.defaults';

describe('mapOcrModuleConfig', () => {
  const sampleRule: OcrFieldRuleDto = {
    id: 'apv-1',
    fieldKey: 'supplierName',
    label: 'Supplier Name',
    dataType: 'text',
    extractionEnabled: true,
    required: true,
    confidenceThreshold: 90,
    autoFill: true,
  };

  const baseRecord: OcrModuleConfig = {
    id: 'test-uuid-1',
    companyId: 10,
    moduleCode: 'APV',
    moduleName: 'Accounts Payable Voucher',
    documentType: 'Supplier Invoice',
    category: 'Accounts Payable',
    ocrEnabled: true,
    reviewPolicy: 'Always Require Review',
    defaultConfidenceThreshold: 85,
    extractLineItems: true,
    status: 'Active',
    fieldRules: [
      {
        id: 'apv-1',
        fieldKey: 'supplierName',
        label: 'Supplier Name',
        dataType: 'text',
        extractionEnabled: true,
        required: true,
        confidenceThreshold: 90,
        autoFill: true,
      },
    ],
    createdByUserId: 1,
    updatedByUserId: 2,
    createdAt: new Date('2026-09-15T08:00:00.000Z'),
    updatedAt: new Date('2026-09-16T10:30:00.000Z'),
  };

  it('maps record with array fieldRules and custom actorName', () => {
    const result = mapOcrModuleConfig(baseRecord, 'Super Admin');

    expect(result).toEqual({
      id: 'test-uuid-1',
      companyId: 10,
      moduleCode: 'APV',
      moduleName: 'Accounts Payable Voucher',
      documentType: 'Supplier Invoice',
      category: 'Accounts Payable',
      ocrEnabled: true,
      reviewPolicy: 'Always Require Review',
      defaultConfidenceThreshold: 85,
      extractLineItems: true,
      status: 'Active',
      fieldRules: [sampleRule],
      createdAt: '2026-09-15T08:00:00.000Z',
      updatedAt: '2026-09-16T10:30:00.000Z',
      updatedBy: 'Super Admin',
    });
  });

  it('parses JSON string fieldRules and defaults actorName to Administrator', () => {
    const recordWithStringRules: OcrModuleConfig = {
      ...baseRecord,
      fieldRules: JSON.stringify([sampleRule]),
    };

    const result = mapOcrModuleConfig(recordWithStringRules, null);

    expect(result.fieldRules).toEqual([sampleRule]);
    expect(result.updatedBy).toBe('Administrator');
  });

  it('accepts an empty rule array without synthesizing rules', () => {
    const result = mapOcrModuleConfig({ ...baseRecord, fieldRules: [] });
    expect(result.fieldRules).toEqual([]);
  });

  it.each([
    ['null JSON', null],
    ['a JSON string that is not an array', 'hello'],
    ['an object instead of an array', {}],
    ['an array containing null', [null]],
    ['a rule with a non-string fieldKey', [{ ...sampleRule, fieldKey: 123 }]],
    ['a rule missing a required property', [{ id: 'r1', fieldKey: 'supplierName' }]],
    ['a confidence threshold below the supported range', [{ ...sampleRule, confidenceThreshold: 49 }]],
    ['a confidence threshold above the supported range', [{ ...sampleRule, confidenceThreshold: 101 }]],
    ['a non-integer confidence threshold', [{ ...sampleRule, confidenceThreshold: 90.5 }]],
    ['an unsupported data type', [{ ...sampleRule, dataType: 'identifier' }]],
    ['a null optional boolean', [{ ...sampleRule, alwaysReview: null }]],
    ['a rule with an unrecognized property', [{ ...sampleRule, extractionField: 'name' }]],
    ['invalid legacy JSON text', '{not-json'],
  ])('rejects persisted fieldRules when it contains %s', (_description, fieldRules) => {
    expect(() => mapOcrModuleConfig({ ...baseRecord, fieldRules })).toThrow('Stored OCR configuration is invalid. Contact an administrator.');
  });

  it('rejects an unsupported persisted review policy', () => {
    expect(() => mapOcrModuleConfig({ ...baseRecord, reviewPolicy: 'Auto Approve' })).toThrow('Stored OCR configuration is invalid. Contact an administrator.');
  });

  it('validates every existing seeded default configuration', () => {
    for (const config of SystemDefaultOcrModuleConfigs) {
      expect(() => mapOcrModuleConfig({ ...baseRecord, ...config, fieldRules: JSON.parse(JSON.stringify(config.fieldRules)) })).not.toThrow();
    }
  });
});
