import { ApiProperty } from '@nestjs/swagger';

export class BranchRolePermissionResponseDto {
  @ApiProperty()
  permissionId!: number;

  @ApiProperty()
  permissionCode!: string;

  @ApiProperty()
  permissionName!: string;

  @ApiProperty()
  moduleCode!: string;

  @ApiProperty()
  moduleName!: string;

  @ApiProperty()
  canView!: boolean;

  @ApiProperty()
  canCreate!: boolean;

  @ApiProperty()
  canUpdate!: boolean;

  @ApiProperty()
  canCancel!: boolean;

  @ApiProperty()
  canUncancel!: boolean;

  @ApiProperty()
  canExport!: boolean;

  @ApiProperty({ type: [String] })
  actions!: string[];
}

export class BranchRoleResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ nullable: true })
  description!: string | null;

  @ApiProperty()
  roleType!: string;

  @ApiProperty()
  scopeLevel!: string;

  @ApiProperty()
  isSystem!: boolean;

  @ApiProperty()
  isActive!: boolean;

  @ApiProperty({ description: 'True when the role code matches a Super Admin default role.' })
  isDefaultRole!: boolean;

  @ApiProperty({ description: 'True when the Super Admin deactivated the matching default role; the company cannot activate it.' })
  isDeactivatedBySuperAdmin!: boolean;

  @ApiProperty({ type: [BranchRolePermissionResponseDto] })
  permissions!: BranchRolePermissionResponseDto[];
}

export class BranchRoleListResponseDto {
  @ApiProperty({ type: [BranchRoleResponseDto] })
  roles!: BranchRoleResponseDto[];
}

export class BranchRoleContainerResponseDto {
  @ApiProperty({ type: BranchRoleResponseDto })
  role!: BranchRoleResponseDto;
}

export class SaveBranchRoleResponseDto extends BranchRoleContainerResponseDto {
  @ApiProperty()
  message!: string;
}

export class BranchPermissionCatalogLeafResponseDto {
  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  permissionCode!: string;

  @ApiProperty({ type: [String] })
  actions!: string[];
}

export class BranchPermissionCatalogSectionResponseDto {
  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: [BranchPermissionCatalogLeafResponseDto] })
  submodules!: BranchPermissionCatalogLeafResponseDto[];
}

export class BranchPermissionCatalogResponseDto {
  @ApiProperty({ type: [BranchPermissionCatalogSectionResponseDto] })
  modules!: BranchPermissionCatalogSectionResponseDto[];
}
