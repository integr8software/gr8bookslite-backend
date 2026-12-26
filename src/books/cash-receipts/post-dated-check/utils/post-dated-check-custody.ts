import { ConflictException } from '@nestjs/common';
import { PostDatedCheckStatus, PostDatedCheckType, Prisma } from '#gr8neo/prisma/books';

export function normalizeCheckText(value: string) {
  return value.trim().replace(/\s+/g, ' ').toUpperCase();
}

export function buildActiveCheckKey(partyId: bigint, pdcBank: string, pdcNo: string) {
  return JSON.stringify([partyId.toString(), normalizeCheckText(pdcBank), normalizeCheckText(pdcNo)]);
}

export async function assertPostDatedCheckReady(tx: Prisma.TransactionClient, companyId: number, registryId: bigint, status: PostDatedCheckStatus) {
  const registry = await tx.postDatedCheckRegistry.findFirst({
    where: { id: registryId, companyId, status },
    include: { details: { include: { sourceDetail: { include: { registry: { omit: { attachments: true } } } } } } },
    omit: { attachments: true },
  });
  if (!registry) throw new ConflictException('Post Dated Check changed. Refresh and try again.');
  if (!registry.details.length) throw new ConflictException('Post Dated Check has no checks.');

  if (registry.type === PostDatedCheckType.LODGMENT) {
    if (registry.details.some((detail) => !detail.activeCheckKey)) throw new ConflictException('A check in this lodgment is no longer reserved.');
    return;
  }

  for (const detail of registry.details) {
    const source = detail.sourceDetail;
    if (
      !source ||
      detail.activeSourceDetailId !== source.id ||
      source.registry.companyId !== companyId ||
      source.registry.branchUnitId !== registry.branchUnitId ||
      source.registry.partyId !== registry.partyId ||
      source.registry.type !== PostDatedCheckType.LODGMENT ||
      source.registry.status !== PostDatedCheckStatus.POSTED
    )
      throw new ConflictException(`Check ${detail.pdcNo} is no longer available for release. Refresh and try again.`);
  }
}

export async function endReleasedCheckCustody(tx: Prisma.TransactionClient, companyId: number, registryId: bigint) {
  const released = await tx.postDatedCheckDetail.findMany({
    where: { registryId, companyId, activeSourceDetailId: { not: null } },
    select: { activeSourceDetailId: true },
  });
  const sourceIds = released.flatMap((detail) => (detail.activeSourceDetailId === null ? [] : [detail.activeSourceDetailId]));
  if (!sourceIds.length) return;
  await tx.postDatedCheckDetail.updateMany({ where: { id: { in: sourceIds }, companyId }, data: { activeCheckKey: null } });
}

export async function freePostDatedCheckReservations(tx: Prisma.TransactionClient, companyId: number, registryId: bigint) {
  await tx.postDatedCheckDetail.updateMany({ where: { registryId, companyId }, data: { activeCheckKey: null, activeSourceDetailId: null } });
}
