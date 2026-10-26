import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { OcrFieldRuleDto, SaveOcrModuleConfigDto } from './save-ocr-module-config.dto';

describe('SaveOcrModuleConfigDto Validation', () => {
  const validFieldRule: OcrFieldRuleDto = {
    id: 'f-1',
    fieldKey: 'totalAmount',
    label: 'Total Amount',
    dataType: 'currency',
    extractionEnabled: true,
    required: true,
    confidenceThreshold: 90,
    autoFill: true,
  };

  const validDtoData = {
    moduleCode: 'APV',
    moduleName: 'Accounts Payable Voucher',
    documentType: 'Supplier Invoice',
    category: 'Accounts Payable',
    ocrEnabled: true,
    reviewPolicy: 'Always Require Review',
    defaultConfidenceThreshold: 85,
    extractLineItems: true,
    status: 'Active',
    fieldRules: [validFieldRule],
  };

  it('accepts valid configuration and field rules', async () => {
    const dto = plainToInstance(SaveOcrModuleConfigDto, validDtoData);
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
  });

  it('rejects default confidence threshold below 50', async () => {
    const dto = plainToInstance(SaveOcrModuleConfigDto, {
      ...validDtoData,
      defaultConfidenceThreshold: 45,
    });
    const errors = await validate(dto);
    expect(errors.some((e) => e.property === 'defaultConfidenceThreshold')).toBe(true);
  });

  it('rejects default confidence threshold above 100', async () => {
    const dto = plainToInstance(SaveOcrModuleConfigDto, {
      ...validDtoData,
      defaultConfidenceThreshold: 105,
    });
    const errors = await validate(dto);
    expect(errors.some((e) => e.property === 'defaultConfidenceThreshold')).toBe(true);
  });

  it('rejects field confidence threshold below 50', async () => {
    const dto = plainToInstance(SaveOcrModuleConfigDto, {
      ...validDtoData,
      fieldRules: [{ ...validFieldRule, confidenceThreshold: 49 }],
    });
    const errors = await validate(dto);
    expect(errors.some((e) => e.property === 'fieldRules')).toBe(true);
  });

  it('rejects field confidence threshold above 100', async () => {
    const dto = plainToInstance(SaveOcrModuleConfigDto, {
      ...validDtoData,
      fieldRules: [{ ...validFieldRule, confidenceThreshold: 101 }],
    });
    const errors = await validate(dto);
    expect(errors.some((e) => e.property === 'fieldRules')).toBe(true);
  });

  it('rejects unsupported review policy', async () => {
    const dto = plainToInstance(SaveOcrModuleConfigDto, {
      ...validDtoData,
      reviewPolicy: 'Auto Post Everything',
    });
    const errors = await validate(dto);
    expect(errors.some((e) => e.property === 'reviewPolicy')).toBe(true);
  });

  it('rejects unsupported category', async () => {
    const dto = plainToInstance(SaveOcrModuleConfigDto, {
      ...validDtoData,
      category: 'Unknown Category',
    });
    const errors = await validate(dto);
    expect(errors.some((e) => e.property === 'category')).toBe(true);
  });

  it('accepts granular field overrides within 50-100 range', async () => {
    const dto = plainToInstance(SaveOcrModuleConfigDto, {
      ...validDtoData,
      fieldRules: [
        { ...validFieldRule, id: 'f-1', confidenceThreshold: 50 },
        { ...validFieldRule, id: 'f-2', confidenceThreshold: 75 },
        { ...validFieldRule, id: 'f-3', confidenceThreshold: 100 },
      ],
    });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
  });
});
