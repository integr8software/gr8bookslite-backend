import type { CompanyUnitType, MembershipRole } from '#gr8neo/prisma/core';

export interface WorkspaceUserAssignedUnitResponse {
  id: number;
  companyId: number;
  type: CompanyUnitType;
  name: string;
  displayName: string | null;
  isActive: boolean;
  companyRoleId?: number | null;
  companyRole?: {
    id: number;
    name: string;
    code: string;
  } | null;
}

export interface WorkspaceUserCompanyAssignmentResponse {
  companyId: number;
  unitIds: number[];
  units: WorkspaceUserAssignedUnitResponse[];
  role: MembershipRole;
  companyRoleId: number | null;
}

export interface WorkspaceUserResponse {
  id: number;
  name: string;
  email: string;
  contactNumber: string | null;
  status: string;
  lastLogin: string | null;
  profileImageUrl: string | null;
  companyAssignments: WorkspaceUserCompanyAssignmentResponse[];
  isSharedAccount: boolean;
  createdAt: Date;
  updatedAt: Date | null;
}
