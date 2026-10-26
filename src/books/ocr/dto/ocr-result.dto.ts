import { ApiExtraModels, ApiProperty, ApiPropertyOptional, getSchemaPath } from '@nestjs/swagger';
import { OCR_EXTRACTION_STATUS, type OcrExtractionStatus } from '../ocr-domain.constants';

export class AlternateCandidateDto {
  @ApiProperty({
    description: 'Extracted candidate value',
    oneOf: [{ type: 'string' }, { type: 'number' }],
  })
  value!: string | number;

  @ApiProperty({ description: 'Confidence score (0-100)', example: 82.5 })
  confidence!: number;
}

export class ExtractedFieldDto {
  @ApiProperty({ description: 'System field key', example: 'supplierName' })
  fieldKey!: string;

  @ApiProperty({ description: 'User-facing field label', example: 'Supplier Name' })
  label!: string;

  @ApiProperty({
    description: 'Extracted normalized value',
    nullable: true,
    oneOf: [{ type: 'string' }, { type: 'number' }],
    example: 'ABC Supplies Inc.',
  })
  value!: string | number | null;

  @ApiProperty({ description: 'Confidence score (0-100)', example: 96.2 })
  confidence!: number;

  @ApiProperty({ description: 'Whether the field confidence meets or exceeds the configured threshold', example: true })
  meetsThreshold!: boolean;

  @ApiProperty({ description: 'Whether this field is eligible for automatic form field population', example: true })
  autoFillEligible!: boolean;

  @ApiProperty({ description: 'Configured confidence threshold for this field', example: 90 })
  ruleThreshold!: number;

  @ApiProperty({ description: 'Field data type', example: 'text' })
  dataType!: string;

  @ApiProperty({ description: 'Whether this field is mandatory', example: true })
  required!: boolean;

  @ApiPropertyOptional({
    description: 'Alternative candidate detections found in the document',
    type: [AlternateCandidateDto],
  })
  alternateCandidates?: AlternateCandidateDto[];
}

export class ExtractedLineItemDto {
  @ApiProperty({ description: '1-based line sequence number', example: 1 })
  lineNumber!: number;

  @ApiPropertyOptional({ description: 'Item name or description', example: 'Bond Paper A4' })
  itemDescription?: string;

  @ApiPropertyOptional({ description: 'Item quantity', example: 10 })
  quantity?: number;

  @ApiPropertyOptional({ description: 'Item unit price', example: 250.0 })
  unitPrice?: number;

  @ApiPropertyOptional({ description: 'Line total amount', example: 2500.0 })
  totalAmount?: number;

  @ApiProperty({ description: 'Confidence score of the line item (0-100)', example: 94.0 })
  confidence!: number;
}

export class OcrExtractionMetadataDto {
  @ApiProperty({ description: 'Original uploaded file name', example: 'invoice_2026.pdf' })
  fileName!: string;

  @ApiProperty({ description: 'Uploaded file size in bytes', example: 154200 })
  fileSizeBytes!: number;

  @ApiProperty({ description: 'Detected MIME type', example: 'application/pdf' })
  mimeType!: string;

  @ApiPropertyOptional({ description: 'Document page count if known', example: 1 })
  pageCount?: number;

  @ApiProperty({ description: 'Number of active fields successfully extracted', example: 7 })
  extractedFieldCount!: number;

  @ApiProperty({ description: 'Number of extracted fields below their confidence threshold', example: 0 })
  lowConfidenceFieldCount!: number;

  @ApiProperty({ description: 'Number of mandatory fields not found in the document', example: 0 })
  missingRequiredFieldCount!: number;

  @ApiPropertyOptional({ description: 'Whether image preprocessing was applied prior to OCR', example: true })
  preprocessingApplied?: boolean;

  @ApiPropertyOptional({
    description: 'List of image preprocessing operations executed',
    type: [String],
    example: ['auto-rotate', 'grayscale', 'normalize', 'sharpen'],
  })
  preprocessingOperations?: string[];
}

@ApiExtraModels(ExtractedFieldDto, AlternateCandidateDto)
export class OcrExtractionResultDto {
  @ApiProperty({ description: 'Extraction operation success status', example: true })
  success!: boolean;

  @ApiProperty({ description: 'Target module code', example: 'APV' })
  moduleCode!: string;

  @ApiProperty({ description: 'Company ID', example: 1 })
  companyId!: number;

  @ApiProperty({ description: 'Target document type', example: 'Supplier Invoice / Billing Statement' })
  documentType!: string;

  @ApiProperty({ description: 'Average confidence percentage across extracted active fields', example: 92.4 })
  overallConfidence!: number;

  @ApiProperty({ description: 'Whether human review is required before recording/posting', example: true })
  reviewRequired!: boolean;

  @ApiProperty({ description: 'Review policy applied', example: 'Always Require Review' })
  reviewPolicy!: string;

  @ApiProperty({ description: 'Document extraction status', enum: Object.values(OCR_EXTRACTION_STATUS), example: OCR_EXTRACTION_STATUS.SUCCESS })
  status!: OcrExtractionStatus;

  @ApiProperty({
    description: 'Extracted fields keyed by fieldKey',
    type: 'object',
    additionalProperties: { $ref: getSchemaPath(ExtractedFieldDto) },
  })
  fields!: Record<string, ExtractedFieldDto>;

  @ApiProperty({ description: 'Extracted table line items', type: [ExtractedLineItemDto] })
  lineItems!: ExtractedLineItemDto[];

  @ApiProperty({ description: 'Extraction and file metadata', type: OcrExtractionMetadataDto })
  metadata!: OcrExtractionMetadataDto;

  @ApiProperty({ description: 'Informational warnings or policy notices', type: [String] })
  warnings!: string[];
}
