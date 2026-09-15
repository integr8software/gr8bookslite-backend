import type { OcrModuleConfig } from '@prisma/client';
import type { OcrModuleConfigResponseDto } from '../dto/ocr-module-config-response.dto';
import type { OcrFieldRuleDto, OcrSupportedReviewPolicy } from '../dto/save-ocr-module-config.dto';

export function mapOcrModuleConfig(record: OcrModuleConfig, actorName?: string | null): OcrModuleConfigResponseDto {
  const fieldRules = Array.isArray(record.fieldRules)
    ? (record.fieldRules as unknown as OcrFieldRuleDto[])
    : typeof record.fieldRules === 'string'
      ? (JSON.parse(record.fieldRules) as OcrFieldRuleDto[])
      : [];

  return {
    id: record.id,
    companyId: record.companyId,
    moduleCode: record.moduleCode,
    moduleName: record.moduleName,
    documentType: record.documentType,
    category: record.category,
    ocrEnabled: record.ocrEnabled,
    reviewPolicy: record.reviewPolicy as OcrSupportedReviewPolicy,
    defaultConfidenceThreshold: record.defaultConfidenceThreshold,
    extractLineItems: record.extractLineItems,
    status: record.status,
    fieldRules,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    updatedBy: actorName ?? 'Administrator',
  };
}
