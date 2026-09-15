import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, Min, ValidateNested } from 'class-validator';

export const OcrSupportedCategories = ['Accounts Payable', 'Inventory', 'Cash Management', 'Purchasing', 'Sales'] as const;

export const OcrSupportedReviewPolicies = ['Always Require Review', 'Review Low-Confidence Fields', 'Standard Review'] as const;
export type OcrSupportedReviewPolicy = (typeof OcrSupportedReviewPolicies)[number];

export const OcrSupportedFieldDataTypes = ['text', 'currency', 'date', 'tin', 'number', 'table'] as const;

export const OcrSupportedStatuses = ['Active', 'Inactive'] as const;

export class OcrFieldRuleDto {
  @IsString()
  @IsNotEmpty()
  id!: string;

  @IsString()
  @IsNotEmpty()
  fieldKey!: string;

  @IsString()
  @IsNotEmpty()
  label!: string;

  @IsIn(OcrSupportedFieldDataTypes)
  dataType!: 'text' | 'currency' | 'date' | 'tin' | 'number' | 'table';

  @IsBoolean()
  extractionEnabled!: boolean;

  @IsBoolean()
  required!: boolean;

  @IsInt()
  @Min(50, { message: 'Field confidence threshold must be at least 50' })
  @Max(100, { message: 'Field confidence threshold cannot exceed 100' })
  confidenceThreshold!: number;

  @IsBoolean()
  autoFill!: boolean;

  @IsOptional()
  @IsBoolean()
  alwaysReview?: boolean;
}

export class SaveOcrModuleConfigDto {
  @IsString()
  @IsNotEmpty()
  moduleCode!: string;

  @IsString()
  @IsNotEmpty()
  moduleName!: string;

  @IsString()
  @IsNotEmpty()
  documentType!: string;

  @IsIn(OcrSupportedCategories, { message: 'Invalid OCR document category' })
  category!: 'Accounts Payable' | 'Inventory' | 'Cash Management' | 'Purchasing' | 'Sales';

  @IsBoolean()
  ocrEnabled!: boolean;

  @IsIn(OcrSupportedReviewPolicies, { message: 'Invalid OCR review policy' })
  reviewPolicy!: 'Always Require Review' | 'Review Low-Confidence Fields' | 'Standard Review';

  @IsInt()
  @Min(50, { message: 'Default confidence threshold must be at least 50' })
  @Max(100, { message: 'Default confidence threshold cannot exceed 100' })
  defaultConfidenceThreshold!: number;

  @IsBoolean()
  extractLineItems!: boolean;

  @IsIn(OcrSupportedStatuses, { message: 'Status must be Active or Inactive' })
  status!: 'Active' | 'Inactive';

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OcrFieldRuleDto)
  fieldRules!: OcrFieldRuleDto[];
}
