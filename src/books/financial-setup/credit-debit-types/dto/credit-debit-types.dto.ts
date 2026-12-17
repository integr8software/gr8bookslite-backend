import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEnum, IsNotEmpty, IsString, MaxLength } from 'class-validator';

export enum MemoKind {
  CREDIT = 'CREDIT',
  DEBIT = 'DEBIT',
}
export enum MemoTypeStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
}

export class CreditDebitTypesStatusDto {
  @ApiProperty({ enum: MemoTypeStatus })
  @IsEnum(MemoTypeStatus)
  status!: MemoTypeStatus;
}

export class SaveCreditDebitTypesDto extends CreditDebitTypesStatusDto {
  @ApiProperty({ enum: MemoKind })
  @IsEnum(MemoKind)
  memoKind!: MemoKind;

  @ApiProperty({ maxLength: 250 })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(250)
  name!: string;

  @ApiProperty({ maxLength: 500 })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  description!: string;

  @ApiProperty({ example: '12', description: 'Chart of Accounts ID of the default account: an active posting account of the company.' })
  @IsString()
  @IsNotEmpty()
  defaultCoaId!: string;
}

export class CreditDebitTypesRecordResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: MemoKind })
  memoKind!: MemoKind;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  description!: string;

  @ApiProperty({ type: String, nullable: true })
  defaultCoaId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  defaultCoaCode!: string | null;

  @ApiProperty({ type: String, nullable: true })
  defaultCoaTitle!: string | null;

  @ApiProperty({ enum: MemoTypeStatus })
  status!: MemoTypeStatus;
}

export class CreditDebitTypesPermissionsResponseDto {
  @ApiProperty()
  canView!: boolean;

  @ApiProperty()
  canCreate!: boolean;

  @ApiProperty()
  canUpdate!: boolean;

  @ApiProperty()
  canExport!: boolean;

  @ApiProperty({ required: false })
  canImport?: boolean;
}

export class CreditDebitTypesListResponseDto {
  @ApiProperty({ type: [CreditDebitTypesRecordResponseDto] })
  records!: CreditDebitTypesRecordResponseDto[];

  @ApiProperty({ type: CreditDebitTypesPermissionsResponseDto })
  permissions!: CreditDebitTypesPermissionsResponseDto;
}

export class CreditDebitTypesOptionsResponseDto {
  @ApiProperty({ type: [CreditDebitTypesRecordResponseDto] })
  records!: CreditDebitTypesRecordResponseDto[];
}

export class CreditDebitTypesContainerResponseDto {
  @ApiProperty({ type: CreditDebitTypesRecordResponseDto })
  record!: CreditDebitTypesRecordResponseDto;
}
