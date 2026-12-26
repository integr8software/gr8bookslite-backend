import { BadRequestException } from '@nestjs/common';
import { Prisma, TransactionNumberInputMode } from '#gr8neo/prisma/books';
import {
  findTransactionNumberForCompanyBranch,
  generateTemporaryTransactionNumberForCompanyBranch,
  lockNumberSequence,
  resolveTransactionNumberForCompanyBranch,
  resolveUnissuedTransactionNumber,
} from '../../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';
import type {
  TransactionNumberIssueCheck,
  TransactionNumberReferences,
} from '../../../system-administration/transaction-number-sequences/transaction-number-sequence.helper';

export const PostDatedCheckModuleCode = 'PDCW';

type RegistryNumber = { id: bigint; companyId: number; branchUnitId: number; registryNo: string; temporaryId: string | null };

function numberUsedCheck(tx: Prisma.TransactionClient, excludeId?: bigint): TransactionNumberIssueCheck {
  return async (number, { branchUnitId, companyId, scope }) =>
    Boolean(
      await tx.postDatedCheckRegistry.findFirst({
        where: {
          companyId,
          ...(scope === 'branch' ? { branchUnitId } : {}),
          ...(excludeId === undefined ? {} : { id: { not: excludeId } }),
          OR: [{ registryNo: { equals: number, mode: 'insensitive' } }, { temporaryId: { equals: number, mode: 'insensitive' } }],
        },
        select: { id: true },
      }),
    );
}

/** AUTO drafts carry their temporary number; MANUAL drafts keep the typed number. */
export async function createPostDatedCheckDraftNumber(
  tx: Prisma.TransactionClient,
  { requestedNumber, ...scope }: { companyId: number; branchUnitId: number; requestedNumber?: string },
  references: TransactionNumberReferences,
) {
  const context = { ...scope, moduleCode: PostDatedCheckModuleCode };
  const temporaryId = await generateTemporaryTransactionNumberForCompanyBranch(tx, { ...context, isUsed: numberUsedCheck(tx) }, references);
  const sequence = await findTransactionNumberForCompanyBranch(tx, context, references);
  if (sequence?.inputMode !== TransactionNumberInputMode.MANUAL) return { temporaryId, registryNo: temporaryId };
  const registryNo = await resolveTransactionNumberForCompanyBranch(
    tx,
    { ...context, requestedTransactionNumber: requestedNumber, isIssued: numberUsedCheck(tx) },
    references,
  );
  return { temporaryId, registryNo };
}

/** Only MANUAL numbering can change the number of a draft. */
export async function updatePostDatedCheckDraftNumber(
  tx: Prisma.TransactionClient,
  registry: RegistryNumber,
  requestedNumber: string | undefined,
  references: TransactionNumberReferences,
) {
  const { companyId, branchUnitId, registryNo } = registry;
  if (!requestedNumber?.trim() || requestedNumber.trim() === registryNo) return registryNo;
  await lockNumberSequence(tx, companyId, PostDatedCheckModuleCode);
  return resolveUnissuedTransactionNumber(
    tx,
    {
      companyId,
      branchUnitId,
      moduleCode: PostDatedCheckModuleCode,
      requestedTransactionNumber: requestedNumber,
      temporaryTransactionNumber: registryNo,
      isIssued: numberUsedCheck(tx, registry.id),
    },
    references,
  );
}

/** Final approval cannot issue a MANUAL number, so a draft still on its temporary number must get a typed one first. */
export async function assertPostDatedCheckNumberReady(
  tx: Prisma.TransactionClient,
  { companyId, branchUnitId, registryNo, temporaryId }: RegistryNumber,
  references: TransactionNumberReferences,
) {
  if (registryNo !== temporaryId) return;
  const sequence = await findTransactionNumberForCompanyBranch(tx, { companyId, branchUnitId, moduleCode: PostDatedCheckModuleCode }, references);
  if (sequence?.inputMode === TransactionNumberInputMode.MANUAL)
    throw new BadRequestException(`Transaction number is required for manual ${PostDatedCheckModuleCode} numbering.`);
}

/** Number to store when the registry is posted. A number that is already final is kept. */
export async function issuePostDatedCheckNumber(tx: Prisma.TransactionClient, companyId: number, registryId: bigint, references: TransactionNumberReferences) {
  const registry = await tx.postDatedCheckRegistry.findFirstOrThrow({
    where: { id: registryId, companyId },
    select: { branchUnitId: true, registryNo: true, temporaryId: true },
  });
  if (registry.registryNo !== registry.temporaryId) return registry.registryNo;
  return resolveTransactionNumberForCompanyBranch(
    tx,
    { companyId, branchUnitId: registry.branchUnitId, moduleCode: PostDatedCheckModuleCode, isIssued: numberUsedCheck(tx) },
    references,
  );
}
