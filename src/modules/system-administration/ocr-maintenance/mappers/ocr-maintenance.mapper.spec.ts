import type { OcrModuleConfig } from '@prisma/client';
import { mapOcrModuleConfig } from './ocr-maintenance.mapper';
import type { OcrFieldRuleDto } from '../dto/save-ocr-module-config.dto';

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
    fieldRules: [sampleRule] as unknown as OcrModuleConfig['fieldRules'],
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

  it('handles empty or non-array fieldRules gracefully', () => {
    const recordWithNullRules: OcrModuleConfig = {
      ...baseRecord,
      fieldRules: null,
    };

    const result = mapOcrModuleConfig(recordWithNullRules);

    expect(result.fieldRules).toEqual([]);
    expect(result.updatedBy).toBe('Administrator');
  });
});
