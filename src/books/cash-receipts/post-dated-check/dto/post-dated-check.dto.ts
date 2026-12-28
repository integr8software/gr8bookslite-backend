import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator';

export const PostDatedCheckTypes = ['Lodgment', 'Release'] as const;
export type PostDatedCheckTypeValue = (typeof PostDatedCheckTypes)[number];
export const PostDatedCheckStatuses = ['Draft', 'For Approval', 'Posted', 'Disapproved', 'Cancelled'] as const;
export type PostDatedCheckStatusValue = (typeof PostDatedCheckStatuses)[number];

export class PostDatedCheckDetailInputDto {
  @ApiPropertyOptional({ format: 'date', description: 'Lodgment: required check date, YYYY-MM-DD.' })
  @IsOptional()
  @IsString()
  pdcDate?: string;

  @ApiPropertyOptional({ description: 'Lodgment: required issuing bank.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  pdcBank?: string;

  @ApiPropertyOptional({ description: 'Lodgment: required check number. Leading zeros are preserved.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  pdcNo?: string;

  @ApiPropertyOptional({ description: 'Lodgment: optional manual invoice reference. It is not linked to an invoice.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  referenceNo?: string;

  @ApiPropertyOptional({ description: 'Lodgment: required positive amount with at most two decimals.' })
  @IsOptional()
  @IsNumber()
  amount?: number;

  @ApiPropertyOptional({ nullable: true, description: 'Release: required original lodgment detail ID. Ignored for a Lodgment.' })
  @IsOptional()
  @IsString()
  sourceDetailId?: string | null;
}

export class SavePostDatedCheckDto {
  @ApiPropertyOptional({ description: 'Used only when PDCW numbering is Manual: required on create, and can change while the registry is a draft.' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  registryNo?: string;

  @ApiProperty({ format: 'date', description: 'YYYY-MM-DD' })
  @IsString()
  registryDate!: string;

  @ApiProperty({ description: 'Customer party ID. A lodgment needs an active customer.' })
  @IsString()
  partyId!: string;

  @ApiProperty({ enum: PostDatedCheckTypes })
  @IsIn(PostDatedCheckTypes)
  type!: PostDatedCheckTypeValue;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  remarks?: string;

  @ApiPropertyOptional({ type: 'array', items: { type: 'object' }, description: 'Files with their base64 content. Omit to keep the saved files.' })
  @IsOptional()
  @IsArray()
  @IsObject({ each: true })
  attachments?: Record<string, unknown>[];

  @ApiProperty({ type: [PostDatedCheckDetailInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => PostDatedCheckDetailInputDto)
  details!: PostDatedCheckDetailInputDto[];
}

export class CreatePostDatedCheckDto extends SavePostDatedCheckDto {
  @ApiProperty()
  @IsInt()
  @Min(1)
  branchUnitId!: number;
}

export class UpdatePostDatedCheckDto extends SavePostDatedCheckDto {
  @ApiPropertyOptional({ description: 'When sent, must match the branch of the draft.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  branchUnitId?: number;
}

export class PostDatedCheckNumberSuggestionResponseDto {
  @ApiProperty({ enum: ['AUTO', 'MANUAL'] })
  inputMode!: 'AUTO' | 'MANUAL';

  @ApiProperty({ description: 'Next temporary PDCW number in AUTO mode; empty in MANUAL mode. Not reserved.' })
  transactionNumber!: string;
}

export class PostDatedCheckPartyResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  partyCode!: string;

  @ApiProperty()
  partyName!: string;
}

export class PostDatedCheckDetailResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  lineNumber!: number;

  @ApiProperty({ format: 'date' })
  pdcDate!: string;

  @ApiProperty()
  pdcBank!: string;

  @ApiProperty()
  pdcNo!: string;

  @ApiProperty()
  referenceNo!: string;

  @ApiProperty()
  amount!: number;

  @ApiProperty({ type: String, nullable: true, description: 'Original lodgment detail ID; null on lodgment lines.' })
  sourceDetailId!: string | null;
}

export class PostDatedCheckResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  branchUnitId!: number;

  @ApiProperty({ description: 'Temporary number until posting in AUTO mode.' })
  registryNo!: string;

  @ApiProperty({ format: 'date' })
  registryDate!: string;

  @ApiProperty()
  partyId!: string;

  @ApiProperty()
  partyCode!: string;

  @ApiProperty()
  partyName!: string;

  @ApiProperty({ enum: PostDatedCheckTypes })
  type!: PostDatedCheckTypeValue;

  @ApiProperty()
  remarks!: string;

  @ApiPropertyOptional({ type: 'array', items: { type: 'object' }, description: 'Left out of the registry list.' })
  attachments?: Record<string, unknown>[];

  @ApiProperty()
  totalAmount!: number;

  @ApiProperty({ enum: PostDatedCheckStatuses })
  status!: PostDatedCheckStatusValue;

  @ApiProperty({ type: [PostDatedCheckDetailResponseDto] })
  details!: PostDatedCheckDetailResponseDto[];

  @ApiProperty({ type: String, nullable: true })
  createdBy!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: String, nullable: true })
  updatedBy!: string | null;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class PostDatedCheckPermissionsResponseDto {
  @ApiProperty()
  canView!: boolean;

  @ApiProperty()
  canCreate!: boolean;

  @ApiProperty()
  canUpdate!: boolean;

  @ApiProperty()
  canCancel!: boolean;

  @ApiProperty()
  canExport!: boolean;
}

export class PostDatedCheckMonitoringRowResponseDto {
  @ApiProperty({ description: 'Lodgment detail ID.' })
  id!: string;

  @ApiProperty({ format: 'date' })
  pdcDate!: string;

  @ApiProperty()
  pdcBank!: string;

  @ApiProperty()
  pdcNo!: string;

  @ApiProperty()
  referenceNo!: string;

  @ApiProperty()
  amount!: number;

  @ApiProperty()
  partyCode!: string;

  @ApiProperty()
  partyName!: string;

  @ApiProperty()
  lodgmentId!: string;

  @ApiProperty()
  lodgmentNo!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Posted release of the check; null while it is on hand.' })
  releaseId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  releaseNo!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Audit fields come from the lodgment registry.' })
  createdBy!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: String, nullable: true })
  updatedBy!: string | null;

  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export class PostDatedCheckMonitoringResponseDto {
  @ApiProperty({ type: [PostDatedCheckMonitoringRowResponseDto] })
  checks!: PostDatedCheckMonitoringRowResponseDto[];

  @ApiProperty({ type: PostDatedCheckPermissionsResponseDto })
  permissions!: PostDatedCheckPermissionsResponseDto;
}

export class PostDatedCheckListResponseDto {
  @ApiProperty({ type: [PostDatedCheckResponseDto] })
  registries!: PostDatedCheckResponseDto[];

  @ApiProperty({ type: PostDatedCheckPermissionsResponseDto })
  permissions!: PostDatedCheckPermissionsResponseDto;
}
