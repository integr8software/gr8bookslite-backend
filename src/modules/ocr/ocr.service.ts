import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { loadEsm } from 'load-esm';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { ensureActiveCompanyAccess, getActiveCompanyId } from '../../common/utils/module-access.util';
import { PrismaService } from '../../prisma/prisma.service';
import { OcrMaintenanceService } from '../system-administration/ocr-maintenance/ocr-maintenance.service';
import type { ExtractOcrRequestDto } from './dto/extract-ocr-request.dto';
import type { OcrExtractionResultDto } from './dto/ocr-result.dto';
import { OcrPolicyEvaluator } from './evaluators/ocr-policy.evaluator';
import { OcrNormalizer } from './normalizers/ocr.normalizer';
import { declaredOcrMimeMatchesContent, isAllowedDeclaredOcrMimeType, OCR_UPLOAD_CONFIG } from './ocr-upload.config';
import { OcrImagePreprocessorService } from './processors/ocr-image-preprocessor.service';
import { AwsTextractService } from './providers/aws-textract.service';
import type { UploadedOcrDocumentFile } from './types/uploaded-ocr-document-file.type';
import { OcrResultValidator } from './validators/ocr-result.validator';

export const MAX_OCR_FILE_SIZE_BYTES = OCR_UPLOAD_CONFIG.maxFileSizeBytes;

@Injectable()
export class OcrService {
  private readonly logger = new Logger(OcrService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ocrMaintenanceService: OcrMaintenanceService,
    private readonly awsTextractService: AwsTextractService,
    private readonly ocrNormalizer: OcrNormalizer,
    private readonly ocrPolicyEvaluator: OcrPolicyEvaluator,
    private readonly ocrImagePreprocessor: OcrImagePreprocessorService,
    private readonly ocrResultValidator: OcrResultValidator,
  ) {}

  /**
   * Processes an uploaded document through AWS Textract, normalizes the detected
   * fields according to the module's configuration, evaluates confidence policies,
   * and returns a structured OCR result DTO.
   */
  async extractDocument(user: AuthUser, file: UploadedOcrDocumentFile | undefined, dto: ExtractOcrRequestDto): Promise<OcrExtractionResultDto> {
    // 1. Validate file presence
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException('A valid document file (PDF, JPEG, or PNG) is required for OCR extraction.');
    }

    // 2. Validate file size
    if (file.buffer.length > MAX_OCR_FILE_SIZE_BYTES) {
      throw new BadRequestException('The uploaded document exceeds the maximum allowed size of 10MB.');
    }

    // 3. Compare the declared type with the file content. MIME and filename are client-controlled.
    const mime = file.mimetype?.toLowerCase();
    if (!mime || !isAllowedDeclaredOcrMimeType(mime)) {
      throw new BadRequestException('Only PDF, JPEG, and PNG files are supported for OCR extraction.');
    }
    const { fileTypeFromBuffer } = await loadEsm<typeof import('file-type')>('file-type');
    const detectedType = await fileTypeFromBuffer(file.buffer);
    if (!detectedType || !OCR_UPLOAD_CONFIG.allowedContentTypes.has(detectedType.mime) || !declaredOcrMimeMatchesContent(mime, detectedType.mime)) {
      throw new BadRequestException('The uploaded document content is invalid or does not match a supported file type.');
    }

    // 4. Resolve company exclusively from the authenticated user's active company
    const companyId = getActiveCompanyId(user);
    await ensureActiveCompanyAccess(this.prisma, user, companyId);

    // 5. Retrieve module OCR configuration for this company
    const config = await this.ocrMaintenanceService.findConfigByModuleCode(companyId, dto.moduleCode);

    // 6. Check if OCR is enabled and active for this module
    if (!config.ocrEnabled || config.status !== 'Active') {
      throw new BadRequestException(
        `OCR extraction is currently disabled for ${config.moduleName} (${config.moduleCode}). Please enable it in OCR Maintenance.`,
      );
    }

    this.logger.log(`Starting OCR extraction for company ${companyId}, module ${config.moduleCode}, file '${file.originalname}' (${file.size} bytes)`);

    // 7. Preprocess document in-memory (PDFs bypass automatically)
    const preprocessResult = await this.ocrImagePreprocessor.preprocess(file.buffer, detectedType.mime);
    const textractBuffer = preprocessResult.buffer;

    // 8. Invoke AWS Textract AnalyzeExpenseCommand with document buffer
    const textractOutput = await this.awsTextractService.analyzeExpense(textractBuffer);

    // 9. Normalize Textract output to Gr8Books field structure
    const normalizedData = this.ocrNormalizer.normalize(textractOutput, config);

    // 10. Perform lightweight deterministic accounting consistency validation
    const validationWarnings = this.ocrResultValidator.validate(normalizedData);

    // 11. Evaluate fields against company policy, thresholds, and review rules
    const evaluationResult = this.ocrPolicyEvaluator.evaluate(
      normalizedData,
      config,
      {
        fileName: file.originalname,
        fileSizeBytes: file.size,
        mimeType: file.mimetype,
        preprocessingApplied: preprocessResult.preprocessingApplied,
        preprocessingOperations: preprocessResult.operations,
      },
      validationWarnings,
    );

    this.logger.log(
      `OCR extraction completed for ${config.moduleCode}: status=${evaluationResult.status}, overallConfidence=${evaluationResult.overallConfidence}%, reviewRequired=${evaluationResult.reviewRequired}`,
    );

    return evaluationResult;
  }
}
