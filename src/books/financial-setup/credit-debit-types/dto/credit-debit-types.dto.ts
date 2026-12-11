import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEnum, IsNotEmpty, IsString, MaxLength } from 'class-validator';

export enum MemoKind {
  Credit = 'Credit',
  Debit = 'Debit',
}
export enum MemoTypeStatus {
  Active = 'Active',
  Inactive = 'Inactive',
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

  @ApiProperty({ maxLength: 150 })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  memoType!: string;

  @ApiProperty({ maxLength: 500 })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  purpose!: string;

  @ApiProperty({ maxLength: 250, description: 'Default account title or suggested account alternatives.' })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(250)
  defaultAccount!: string;
}

export class CreditDebitTypesRecordResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: MemoKind })
  memoKind!: MemoKind;

  @ApiProperty()
  memoType!: string;

  @ApiProperty()
  purpose!: string;

  @ApiProperty()
  defaultAccount!: string;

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
