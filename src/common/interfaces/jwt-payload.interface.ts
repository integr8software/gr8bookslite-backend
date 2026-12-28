import { MembershipRole, SystemRole } from '#gr8neo/prisma/core';
import { AppRole } from '../enums/app-role.enum';

export interface JwtPayload {
  sub: number;
  companyId: number | null;
  role: AppRole;
  systemRole: SystemRole;
  membershipRole: MembershipRole | null;
  companyRoleId: number | null;
  /** Login session id; only the user's latest session id is accepted. Absent on tokens issued before single-session enforcement. */
  sid?: string;
}
