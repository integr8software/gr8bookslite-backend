import { Injectable } from '@nestjs/common';
import type { OcrModuleConfigResponseDto } from '../../system-administration/ocr-maintenance/dto/ocr-module-config-response.dto';
import type { OcrSupportedReviewPolicy } from '../../system-administration/ocr-maintenance/dto/save-ocr-module-config.dto';
import type { ExtractedFieldDto, OcrExtractionMetadataDto, OcrExtractionResultDto } from '../dto/ocr-result.dto';
import type { NormalizedOcrData } from '../normalizers/ocr.normalizer';
import { OCR_EXTRACTION_STATUS, type OcrExtractionStatus } from '../ocr-domain.constants';

export interface FileMetadataInput {
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  preprocessingApplied?: boolean;
  preprocessingOperations?: string[];
}

@Injectable()
export class OcrPolicyEvaluator {
  /**
   * Evaluates normalized OCR data against company module configuration and policy rules.
   */
  evaluate(
    normalizedData: NormalizedOcrData,
    config: OcrModuleConfigResponseDto,
    fileMeta: FileMetadataInput,
    additionalWarnings: string[] = [],
  ): OcrExtractionResultDto {
    const fields: Record<string, ExtractedFieldDto> = {};
    const warnings: string[] = [...additionalWarnings];

    let extractedActiveCount = 0;
    let totalActiveConfidence = 0;
    let lowConfidenceCount = 0;
    let missingRequiredCount = 0;

    for (const rule of config.fieldRules) {
      if (rule.dataType === 'table') {
        // Table line items evaluation
        const lineCount = normalizedData.lineItems.length;
        const lineItemAvgConfidence =
          lineCount > 0 ? Math.round((normalizedData.lineItems.reduce((acc, item) => acc + item.confidence, 0) / lineCount) * 10) / 10 : 0;

        const meetsThreshold = lineCount > 0 && lineItemAvgConfidence >= rule.confidenceThreshold;
        const autoFillEligible = meetsThreshold && rule.autoFill && rule.extractionEnabled;

        fields[rule.fieldKey] = {
          fieldKey: rule.fieldKey,
          label: rule.label,
          value: lineCount > 0 ? `${lineCount} item(s) extracted` : null,
          confidence: lineItemAvgConfidence,
          meetsThreshold,
          autoFillEligible,
          ruleThreshold: rule.confidenceThreshold,
          dataType: rule.dataType,
          required: rule.required,
        };

        if (rule.extractionEnabled && lineCount > 0) {
          extractedActiveCount++;
          totalActiveConfidence += lineItemAvgConfidence;
          if (!meetsThreshold) {
            lowConfidenceCount++;
            warnings.push(`Table line items average confidence (${lineItemAvgConfidence}%) is below the configured threshold (${rule.confidenceThreshold}%).`);
          }
        } else if (rule.extractionEnabled && rule.required && lineCount === 0) {
          missingRequiredCount++;
          warnings.push(`Required line items were not detected in the document.`);
        }

        continue;
      }

      // Scalar field evaluation
      const candidates = normalizedData.fieldCandidates[rule.fieldKey] ?? [];
      const primaryCandidate = candidates[0];

      if (primaryCandidate && primaryCandidate.normalizedValue !== '') {
        const confidence = primaryCandidate.confidence;
        const meetsThreshold = confidence >= rule.confidenceThreshold;
        const autoFillEligible = meetsThreshold && rule.autoFill && rule.extractionEnabled;

        const alternates = candidates.slice(1).map((c) => ({
          value: c.normalizedValue,
          confidence: c.confidence,
        }));

        fields[rule.fieldKey] = {
          fieldKey: rule.fieldKey,
          label: rule.label,
          value: primaryCandidate.normalizedValue,
          confidence,
          meetsThreshold,
          autoFillEligible,
          ruleThreshold: rule.confidenceThreshold,
          dataType: rule.dataType,
          required: rule.required,
          alternateCandidates: alternates.length > 0 ? alternates : undefined,
        };

        if (rule.extractionEnabled) {
          extractedActiveCount++;
          totalActiveConfidence += confidence;

          if (!meetsThreshold) {
            lowConfidenceCount++;
            warnings.push(`Field '${rule.label}' confidence (${confidence}%) is below the required threshold (${rule.confidenceThreshold}%).`);
          }
        }
      } else {
        // Field not detected in document
        fields[rule.fieldKey] = {
          fieldKey: rule.fieldKey,
          label: rule.label,
          value: null,
          confidence: 0,
          meetsThreshold: false,
          autoFillEligible: false,
          ruleThreshold: rule.confidenceThreshold,
          dataType: rule.dataType,
          required: rule.required,
        };

        if (rule.extractionEnabled && rule.required) {
          missingRequiredCount++;
          warnings.push(`Required field '${rule.label}' was not detected in the document.`);
        }
      }
    }

    // Calculate overall average confidence across active extracted fields
    const overallConfidence = extractedActiveCount > 0 ? Math.round((totalActiveConfidence / extractedActiveCount) * 10) / 10 : 0;

    // Determine review required based on reviewPolicy
    const reviewRequired = this.determineReviewRequired(config.reviewPolicy, lowConfidenceCount, missingRequiredCount);

    // Determine overall status
    let status: OcrExtractionStatus = OCR_EXTRACTION_STATUS.SUCCESS;
    if (extractedActiveCount === 0) {
      status = OCR_EXTRACTION_STATUS.FAILED;
      warnings.unshift('No recognizable data fields were extracted from this document.');
    } else if (lowConfidenceCount > 0 || missingRequiredCount > 0 || warnings.length > 0) {
      status = OCR_EXTRACTION_STATUS.WARNING;
    }

    const metadata: OcrExtractionMetadataDto = {
      fileName: fileMeta.fileName,
      fileSizeBytes: fileMeta.fileSizeBytes,
      mimeType: fileMeta.mimeType,
      pageCount: normalizedData.pageCount,
      extractedFieldCount: extractedActiveCount,
      lowConfidenceFieldCount: lowConfidenceCount,
      missingRequiredFieldCount: missingRequiredCount,
      preprocessingApplied: fileMeta.preprocessingApplied,
      preprocessingOperations: fileMeta.preprocessingOperations,
    };

    return {
      success: status !== 'FAILED',
      moduleCode: config.moduleCode,
      companyId: config.companyId,
      documentType: config.documentType,
      overallConfidence,
      reviewRequired,
      reviewPolicy: config.reviewPolicy,
      status,
      fields,
      lineItems: normalizedData.lineItems,
      metadata,
      warnings,
    };
  }

  private determineReviewRequired(reviewPolicy: OcrSupportedReviewPolicy, lowConfidenceCount: number, missingRequiredCount: number): boolean {
    switch (reviewPolicy) {
      case 'Always Require Review':
        return true;

      case 'Review Low-Confidence Fields':
      case 'Standard Review':
        return lowConfidenceCount > 0 || missingRequiredCount > 0;

      default:
        return true;
    }
  }
}
