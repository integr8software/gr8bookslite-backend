import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsIn, IsInt, IsNotEmpty, IsString, Max, Min, ValidateIf, ValidateNested } from 'class-validator';

export const OcrSupportedCategories = ['Accounts Payable', 'Inventory', 'Cash Management', 'Purchasing', 'Sales'] as const;

export const OcrSupportedReviewPolicies = ['Always Require Review', 'Review Low-Confidence Fields', 'Standard Review'] as const;
export type OcrSupportedReviewPolicy = (typeof OcrSupportedReviewPolicies)[number];

export const OcrSupportedFieldDataTypes = ['text', 'currency', 'date', 'tin', 'number', 'table'] as const;
export type OcrSupportedFieldDataType = (typeof OcrSupportedFieldDataTypes)[number];

export const OcrSupportedStatuses = ['Active', 'Inactive'] as const;

export class OcrFieldRuleDto {
  @ApiProperty({ description: 'Rule ID', example: 'apv-1' })
  @IsString()
  @IsNotEmpty()
  id!: string;

  @ApiProperty({ description: 'System field key', example: 'supplierName' })
  @IsString()
  @IsNotEmpty()
  fieldKey!: string;

  @ApiProperty({ description: 'Field display label', example: 'Supplier Name' })
  @IsString()
  @IsNotEmpty()
  label!: string;

  @ApiProperty({ enum: OcrSupportedFieldDataTypes, example: 'text' })
  @IsIn(OcrSupportedFieldDataTypes)
  dataType!: OcrSupportedFieldDataType;

  @ApiProperty({ description: 'Whether field extraction is enabled', example: true })
  @IsBoolean()
  extractionEnabled!: boolean;

  @ApiProperty({ description: 'Whether field is mandatory', example: true })
  @IsBoolean()
  required!: boolean;

  @ApiProperty({ description: 'Confidence threshold (50-100)', example: 90 })
  @IsInt()
  @Min(50, { message: 'Field confidence threshold must be at least 50' })
  @Max(100, { message: 'Field confidence threshold cannot exceed 100' })
  confidenceThreshold!: number;

  @ApiProperty({ description: 'Whether to auto-fill form field', example: true })
  @IsBoolean()
  autoFill!: boolean;

  @ApiPropertyOptional({ description: 'Whether this field always triggers review', example: false })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsBoolean()
  alwaysReview?: boolean;
}

export class SaveOcrModuleConfigDto {
  @ApiProperty({ description: 'Module code', example: 'APV' })
  @IsString()
  @IsNotEmpty()
  moduleCode!: string;

  @ApiProperty({ description: 'Module name', example: 'Accounts Payable Voucher' })
  @IsString()
  @IsNotEmpty()
  moduleName!: string;

  @ApiProperty({ description: 'Document type', example: 'Supplier Invoice' })
  @IsString()
  @IsNotEmpty()
  documentType!: string;

  @ApiProperty({ enum: OcrSupportedCategories, example: 'Accounts Payable' })
  @IsIn(OcrSupportedCategories, { message: 'Invalid OCR document category' })
  category!: 'Accounts Payable' | 'Inventory' | 'Cash Management' | 'Purchasing' | 'Sales';

  @ApiProperty({ description: 'Whether OCR is enabled for module', example: true })
  @IsBoolean()
  ocrEnabled!: boolean;

  @ApiProperty({ enum: OcrSupportedReviewPolicies, example: 'Always Require Review' })
  @IsIn(OcrSupportedReviewPolicies, { message: 'Invalid OCR review policy' })
  reviewPolicy!: 'Always Require Review' | 'Review Low-Confidence Fields' | 'Standard Review';

  @ApiProperty({ description: 'Default confidence threshold (50-100)', example: 85 })
  @IsInt()
  @Min(50, { message: 'Default confidence threshold must be at least 50' })
  @Max(100, { message: 'Default confidence threshold cannot exceed 100' })
  defaultConfidenceThreshold!: number;

  @ApiProperty({ description: 'Whether to extract line items', example: true })
  @IsBoolean()
  extractLineItems!: boolean;

  @ApiProperty({ enum: OcrSupportedStatuses, example: 'Active' })
  @IsIn(OcrSupportedStatuses, { message: 'Status must be Active or Inactive' })
  status!: 'Active' | 'Inactive';

  @ApiProperty({ type: [OcrFieldRuleDto], description: 'Configured field extraction rules' })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OcrFieldRuleDto)
  fieldRules!: OcrFieldRuleDto[];
}
