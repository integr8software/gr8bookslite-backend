import { ForbiddenException } from '@nestjs/common';
import { AccessScopeLevel } from '#gr8neo/prisma/core';
import type { AuthUser } from '../../../../common/interfaces/auth-user.interface';
import { hasReservedRoleAccess } from '../../../../common/utils/module-access.util';

export function getPostDatedCheckBranchIds(user: AuthUser, companyId: number): number[] | null {
  if (hasReservedRoleAccess(user, companyId) || user.accessScope === AccessScopeLevel.COMPANY) return null;
  return user.userModules.byBranch.map((branch) => branch.branchUnitId);
}

export function assertPostDatedCheckBranchAccess(user: AuthUser, companyId: number, branchUnitId: number) {
  const branchIds = getPostDatedCheckBranchIds(user, companyId);
  if (branchIds && !branchIds.includes(branchUnitId)) throw new ForbiddenException('You do not have access to this branch.');
}
