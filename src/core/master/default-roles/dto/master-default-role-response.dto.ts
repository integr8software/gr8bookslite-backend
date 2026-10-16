import { ApiProperty } from '@nestjs/swagger';
import { MasterDefaultRoleApplicability } from '#gr8neo/prisma/core';

export class MasterDefaultRoleModuleItemDto {
  @ApiProperty({ example: 'GENERAL_LEDGER' })
  moduleCode!: string;

  @ApiProperty({ example: true })
  canView!: boolean;

  @ApiProperty({ example: true })
  canCreate!: boolean;

  @ApiProperty({ example: true })
  canUpdate!: boolean;

  @ApiProperty({ example: false })
  canCancel!: boolean;

  @ApiProperty({ example: false })
  canUncancel!: boolean;

  @ApiProperty({ example: true })
  canExport!: boolean;

  @ApiProperty({ type: [String], example: ['view', 'create', 'update', 'export'] })
  actions!: string[];
}

export class MasterDefaultRoleItemDto {
  @ApiProperty({ example: 1 })
  id!: number;

  @ApiProperty({ example: 'ACCOUNTANT' })
  code!: string;

  @ApiProperty({ example: 'Accountant' })
  name!: string;

  @ApiProperty({ nullable: true, example: 'Default accountant role' })
  description!: string | null;

  @ApiProperty({ enum: MasterDefaultRoleApplicability, example: MasterDefaultRoleApplicability.ALL })
  applicability!: MasterDefaultRoleApplicability;

  @ApiProperty({ example: true })
  isActive!: boolean;

  @ApiProperty({ enum: ['ACTIVE', 'INACTIVE'], example: 'ACTIVE' })
  status!: 'ACTIVE' | 'INACTIVE';

  @ApiProperty({ type: [String], example: ['ACCOUNTING'] })
  systemCodes!: string[];

  @ApiProperty({ type: [String], example: ['Accounting System'] })
  systemNames!: string[];

  @ApiProperty({ example: 12 })
  moduleCount!: number;

  @ApiProperty({ type: [MasterDefaultRoleModuleItemDto] })
  modules!: MasterDefaultRoleModuleItemDto[];

  @ApiProperty({ type: [Number], example: [] })
  selectedCompanyIds!: number[];

  @ApiProperty({ type: [String], example: [] })
  selectedCompanyNames!: string[];

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}

export class MasterDefaultRoleListResponseDto {
  @ApiProperty({ type: [MasterDefaultRoleItemDto] })
  roles!: MasterDefaultRoleItemDto[];
}

export class MasterDefaultRoleDetailResponseDto {
  @ApiProperty({ type: MasterDefaultRoleItemDto })
  role!: MasterDefaultRoleItemDto;
}

export class MasterDefaultRoleContextModuleDto {
  @ApiProperty({ example: 1 })
  id!: number;

  @ApiProperty({ example: 'GENERAL_LEDGER' })
  code!: string;

  @ApiProperty({ example: 'General Ledger' })
  name!: string;

  @ApiProperty({ nullable: true })
  description!: string | null;

  @ApiProperty({ nullable: true })
  icon!: string | null;

  @ApiProperty({ example: 'ACCOUNTING' })
  systemCode!: string;

  @ApiProperty({ type: [String], example: ['view', 'create', 'update', 'cancel', 'uncancel', 'export'] })
  supportedActions!: string[];
}

export class MasterDefaultRoleContextSystemDto {
  @ApiProperty({ example: 1 })
  id!: number;

  @ApiProperty({ example: 'ACCOUNTING' })
  code!: string;

  @ApiProperty({ example: 'Accounting System' })
  name!: string;

  @ApiProperty({ nullable: true })
  description!: string | null;

  @ApiProperty({ type: [MasterDefaultRoleContextModuleDto] })
  modules!: MasterDefaultRoleContextModuleDto[];
}

export class MasterDefaultRoleContextCompanyDto {
  @ApiProperty({ example: 1 })
  id!: number;

  @ApiProperty({ example: 'Acme Corp' })
  name!: string;

  @ApiProperty({ example: 'ACME' })
  code!: string;
}

export class MasterDefaultRoleContextResponseDto {
  @ApiProperty({ type: [MasterDefaultRoleContextSystemDto] })
  systems!: MasterDefaultRoleContextSystemDto[];

  @ApiProperty({ type: [MasterDefaultRoleContextCompanyDto] })
  companies!: MasterDefaultRoleContextCompanyDto[];
}

export class PropagateMasterDefaultRoleResponseDto {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty({ example: 1 })
  roleId!: number;

  @ApiProperty({ example: 'Accountant' })
  roleName!: string;

  @ApiProperty({ example: 5 })
  propagatedCompanyCount!: number;

  @ApiProperty({ example: 'Default role "Accountant" propagated to 5 companies successfully.' })
  message!: string;
}

export class DeleteMasterDefaultRoleResponseDto {
  @ApiProperty({ example: true })
  success!: boolean;

  @ApiProperty({ example: 'Default role "Accountant" deleted successfully.' })
  message!: string;
}
