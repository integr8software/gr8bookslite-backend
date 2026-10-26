import { InternalServerErrorException } from '@nestjs/common';
import type { OcrModuleConfig } from '#gr8neo/prisma/books';
import type { OcrModuleConfigResponseDto } from '../dto/ocr-module-config-response.dto';
import { OcrSupportedReviewPolicies } from '../dto/save-ocr-module-config.dto';
import { parseOcrFieldRules } from '../ocr-field-rules.validation';

export function mapOcrModuleConfig(record: OcrModuleConfig, actorName?: string | null): OcrModuleConfigResponseDto {
  const fieldRules = parseOcrFieldRules(record.fieldRules);
  const reviewPolicy = OcrSupportedReviewPolicies.find((policy) => policy === record.reviewPolicy);

  if (!reviewPolicy) {
    throw new InternalServerErrorException('Stored OCR configuration is invalid. Contact an administrator.');
  }

  return {
    id: record.id,
    companyId: record.companyId,
    moduleCode: record.moduleCode,
    moduleName: record.moduleName,
    documentType: record.documentType,
    category: record.category,
    ocrEnabled: record.ocrEnabled,
    reviewPolicy,
    defaultConfidenceThreshold: record.defaultConfidenceThreshold,
    extractLineItems: record.extractLineItems,
    status: record.status,
    fieldRules,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    updatedBy: actorName ?? 'Administrator',
  };
}
