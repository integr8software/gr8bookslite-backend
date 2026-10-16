import { Prisma } from '#gr8neo/prisma/core';

export const BranchUserRoleInclude = {
  permissions: {
    where: {
      permission: {
        isActive: true,
        module: { isActive: true },
      },
    },
    include: {
      permission: {
        include: { module: true },
      },
    },
    orderBy: [{ permission: { name: 'asc' } }],
  },
} satisfies Prisma.CompanyRoleInclude;

export const BranchUserMembershipInclude = {
  user: true,
  unitAccess: {
    include: {
      companyRole: {
        include: BranchUserRoleInclude,
      },
    },
  },
} satisfies Prisma.MembershipInclude;

export type BranchUserRoleRecord = Prisma.CompanyRoleGetPayload<{
  include: typeof BranchUserRoleInclude;
}>;

export type BranchUserMembershipRecord = Prisma.MembershipGetPayload<{
  include: typeof BranchUserMembershipInclude;
}>;
