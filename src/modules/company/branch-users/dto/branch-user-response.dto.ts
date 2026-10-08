import { ApiProperty } from '@nestjs/swagger';

export class BranchUserRolePermissionResponseDto {
  @ApiProperty()
  permissionId!: number;

  @ApiProperty()
  permissionCode!: string;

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

export class BranchUserRoleResponseDto {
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

  @ApiProperty({ type: [BranchUserRolePermissionResponseDto] })
  permissions!: BranchUserRolePermissionResponseDto[];
}

export class BranchUserResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  email!: string;

  @ApiProperty({ nullable: true })
  contactNumber!: string | null;

  @ApiProperty()
  status!: string;

  @ApiProperty({ nullable: true })
  profileImageUrl!: string | null;

  @ApiProperty()
  membershipRole!: string;

  @ApiProperty()
  membershipStatus!: string;

  @ApiProperty()
  accessScope!: string;

  @ApiProperty({ nullable: true })
  lastAccessedAt!: string | null;

  @ApiProperty({ type: BranchUserRoleResponseDto, nullable: true })
  companyRole!: BranchUserRoleResponseDto | null;
}

export class BranchUnitResponseDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  companyId!: number;

  @ApiProperty({ nullable: true })
  code!: string | null;

  @ApiProperty()
  name!: string;

  @ApiProperty({ nullable: true })
  displayName!: string | null;

  @ApiProperty()
  type!: string;
}

export class BranchUserListResponseDto {
  @ApiProperty({ type: BranchUnitResponseDto })
  unit!: BranchUnitResponseDto;

  @ApiProperty({ type: [BranchUserResponseDto] })
  users!: BranchUserResponseDto[];
}

export class BranchUserRolesResponseDto {
  @ApiProperty({ type: [BranchUserRoleResponseDto] })
  roles!: BranchUserRoleResponseDto[];
}
