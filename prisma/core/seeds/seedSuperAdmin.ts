import { SystemRole, UserStatus } from '#gr8neo/prisma/core';
import * as bcrypt from 'bcrypt';

import { corePrisma } from '../../seeds/prismaClient';

export async function seedSuperAdmin() {
  const email = process.env.SUPERADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SUPERADMIN_PASSWORD;
  const name = process.env.SUPERADMIN_NAME ?? 'Platform Super Admin';

  if (!email && !password) {
    console.log(
      'Skipped superadmin seed because SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD are not set.',
    );
    return;
  }

  if (!email || !password) {
    throw new Error(
      'Set both SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD, or leave both empty to skip the superadmin seed.',
    );
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const now = new Date();

  const existingUser = await corePrisma.user.findUnique({
    where: { email },
  });

  if (existingUser) {
    await corePrisma.user.update({
      where: { id: existingUser.id },
      data: {
        name,
        passwordHash,
        systemRole: SystemRole.SUPER_ADMIN,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: existingUser.emailVerifiedAt ?? now,
      },
    });

    console.log(`Updated superadmin account: ${email}`);
    return;
  }

  await corePrisma.user.create({
    data: {
      email,
      name,
      passwordHash,
      systemRole: SystemRole.SUPER_ADMIN,
      status: UserStatus.ACTIVE,
      emailVerifiedAt: now,
    },
  });

  console.log(`Created superadmin account: ${email}`);
}
