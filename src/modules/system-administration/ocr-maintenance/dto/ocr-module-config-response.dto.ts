import { ApiProperty } from '@nestjs/swagger';
import { OcrFieldRuleDto, type OcrSupportedReviewPolicy } from './save-ocr-module-config.dto';

export class OcrModuleConfigResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  companyId!: number;

  @ApiProperty()
  moduleCode!: string;

  @ApiProperty()
  moduleName!: string;

  @ApiProperty()
  documentType!: string;

  @ApiProperty()
  category!: string;

  @ApiProperty()
  ocrEnabled!: boolean;

  @ApiProperty()
  reviewPolicy!: OcrSupportedReviewPolicy;

  @ApiProperty()
  defaultConfidenceThreshold!: number;

  @ApiProperty()
  extractLineItems!: boolean;

  @ApiProperty()
  status!: string;

  @ApiProperty({ type: [OcrFieldRuleDto] })
  fieldRules!: OcrFieldRuleDto[];

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;

  @ApiProperty({ required: false, nullable: true })
  updatedBy?: string | null;
}

export class OcrModuleConfigListResponseDto {
  @ApiProperty({ type: [OcrModuleConfigResponseDto] })
  records!: OcrModuleConfigResponseDto[];
}

export class OcrModuleConfigContainerResponseDto {
  @ApiProperty({ type: OcrModuleConfigResponseDto })
  record!: OcrModuleConfigResponseDto;
}
