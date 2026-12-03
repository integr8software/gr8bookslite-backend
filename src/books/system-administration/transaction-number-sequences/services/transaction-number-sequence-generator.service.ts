import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma, TransactionNumberInputMode, TransactionNumberStatus } from '#gr8neo/prisma/books';
import { TransactionNumberBranchUnitTypes } from '../constants/transaction-number-sequence.constants';
import type {
  ResolveTransactionNumberOptions,
  SuggestTransactionNumberOptions,
  TransactionNumberContext,
  TransactionNumberFallbackOptions,
  TransactionNumberIssueCheck,
  TransactionNumberIssueContext,
  GenerateTemporaryTransactionNumberOptions,
  TransactionNumberSequenceWithModule,
  TransactionNumberWriteClient,
  TransactionNumberReferences,
} from '../types/transaction-number-sequence-runtime.types';
import { formatTransactionNumber } from '../utils/transaction-number-format.util';

export async function findTransactionNumberForCompanyBranch(
  tx: TransactionNumberWriteClient,
  {
    branchUnitId,
    companyId,
    moduleCode,
    requireActive = true,
  }: TransactionNumberContext & {
    requireActive?: boolean;
  },
  core?: TransactionNumberReferences,
) {
  await ensureBranchBelongsToCompany(tx, { branchUnitId, companyId, moduleCode }, core);
  if (!core) {
    return legacySequenceQueries(tx).findFirst({
      where: { branchUnitId, module: { code: moduleCode, isActive: true }, ...(requireActive ? { status: TransactionNumberStatus.ACTIVE } : {}) },
      include: { module: { select: { code: true } } },
    });
  }
  const module = await core.module(moduleCode);
  if (!module) return null;

  const sequence = await tx.transactionNumberSequence.findFirst({
    where: {
      branchUnitId,
      moduleId: module.id,
      ...(requireActive ? { status: TransactionNumberStatus.ACTIVE } : {}),
    },
  });
  return sequence ? { ...sequence, module: { code: moduleCode } } : null;
}

export async function generateTransactionNumberForCompanyBranch(
  tx: TransactionNumberWriteClient,
  { branchUnitId, companyId, createDefaultIfMissing = false, isIssued, moduleCode }: SuggestTransactionNumberOptions,
  core?: TransactionNumberReferences,
) {
  await lockNumberSequence(tx, companyId, moduleCode);
  const sequence = await resolveTransactionNumberSequenceForCompanyBranch(
    tx,
    {
      branchUnitId,
      companyId,
      createDefaultIfMissing,
      moduleCode,
    },
    core,
  );

  if (sequence.inputMode === TransactionNumberInputMode.MANUAL) {
    throw new BadRequestException(`Transaction number setup for ${moduleCode} is manual for this branch.`);
  }

  const sequenceScope = await resolveTransactionNumberSequenceScope(tx, { branchUnitId, companyId, moduleCode }, sequence, core);
  const nextNumber = await findNextAvailableTransactionNumber(sequenceScope.sequence, isIssued, {
    branchUnitId,
    companyId,
    moduleCode,
    scope: sequenceScope.scope,
  });

  await tx.transactionNumberSequence.updateMany({
    where: { id: { in: sequenceScope.sequenceIds } },
    data: { currentNumber: nextNumber.runningNumber + 1 },
  });

  return {
    branchUnitId,
    currentNumber: nextNumber.runningNumber + 1,
    inputMode: sequence.inputMode,
    moduleCode: sequence.module.code,
    sequenceId: sequence.id,
    transactionNumber: nextNumber.transactionNumber,
  };
}

export async function suggestTransactionNumberForCompanyBranch(
  tx: TransactionNumberWriteClient,
  { branchUnitId, companyId, createDefaultIfMissing = true, isIssued, moduleCode }: SuggestTransactionNumberOptions,
  core?: TransactionNumberReferences,
) {
  const sequence = await resolveTransactionNumberSequenceForCompanyBranch(
    tx,
    {
      branchUnitId,
      companyId,
      createDefaultIfMissing,
      moduleCode,
    },
    core,
  );

  if (sequence.inputMode === TransactionNumberInputMode.MANUAL) {
    return {
      branchUnitId,
      inputMode: sequence.inputMode,
      moduleCode: sequence.module.code,
      sequenceId: sequence.id,
      transactionNumber: '',
    };
  }

  const sequenceScope = await resolveTransactionNumberSequenceScope(tx, { branchUnitId, companyId, moduleCode }, sequence, core);
  const nextNumber = await findNextAvailableTransactionNumber(sequenceScope.sequence, isIssued, {
    branchUnitId,
    companyId,
    moduleCode,
    scope: sequenceScope.scope,
  });

  return {
    branchUnitId,
    inputMode: sequence.inputMode,
    moduleCode: sequence.module.code,
    sequenceId: sequence.id,
    transactionNumber: nextNumber.transactionNumber,
  };
}

export async function resolveTransactionNumberForCompanyBranch(
  tx: TransactionNumberWriteClient,
  { branchUnitId, companyId, createDefaultIfMissing = true, isIssued, moduleCode, requestedTransactionNumber }: ResolveTransactionNumberOptions,
  core?: TransactionNumberReferences,
) {
  await lockNumberSequence(tx, companyId, moduleCode);
  const sequence = await resolveTransactionNumberSequenceForCompanyBranch(
    tx,
    {
      branchUnitId,
      companyId,
      createDefaultIfMissing,
      moduleCode,
    },
    core,
  );

  if (sequence.inputMode === TransactionNumberInputMode.MANUAL) {
    // A temporary ID is system-reserved, so a `TMP-` preview sent back by a form is not a manual entry.
    const transactionNumber = pickRequestedTransactionNumber(null, requestedTransactionNumber) ?? '';

    if (!transactionNumber) {
      throw new BadRequestException(`Transaction number is required for manual ${moduleCode} numbering.`);
    }

    const sequenceScope = await resolveTransactionNumberSequenceScope(tx, { branchUnitId, companyId, moduleCode }, sequence, core);

    if (
      isIssued &&
      (await isIssued(transactionNumber, {
        branchUnitId,
        companyId,
        moduleCode,
        scope: sequenceScope.scope,
      }))
    ) {
      throw new BadRequestException(`Transaction number ${transactionNumber} has already been issued for ${moduleCode}.`);
    }

    return transactionNumber;
  }

  return (
    await generateTransactionNumberForCompanyBranch(
      tx,
      {
        branchUnitId,
        companyId,
        createDefaultIfMissing,
        isIssued,
        moduleCode,
      },
      core,
    )
  ).transactionNumber;
}

/**
 * First typed number that is not a temporary ID (the record's own, or a stale `TMP-` preview sent back by a form);
 * MANUAL issuance uses it, AUTO ignores it.
 */
export function pickRequestedTransactionNumber(temporaryTransactionNumber: string | null | undefined, ...candidates: Array<string | null | undefined>) {
  for (const candidate of candidates) {
    const value = candidate?.trim();
    if (value && value !== temporaryTransactionNumber && !value.includes('TMP-')) return value;
  }
  return null;
}

/**
 * Number stored on an unissued record (Draft / For Approval). MANUAL keeps the typed number so a later
 * status-only issuance (approval, post) can use it; AUTO and an empty entry keep the temporary ID.
 * `isIssued` must exclude the record itself.
 */
export async function resolveUnissuedTransactionNumber(
  tx: TransactionNumberWriteClient,
  {
    branchUnitId,
    companyId,
    isIssued,
    moduleCode,
    requestedTransactionNumber,
    temporaryTransactionNumber,
  }: TransactionNumberContext & {
    isIssued?: TransactionNumberIssueCheck;
    requestedTransactionNumber?: string | null;
    temporaryTransactionNumber: string;
  },
  core?: TransactionNumberReferences,
) {
  const requested = pickRequestedTransactionNumber(temporaryTransactionNumber, requestedTransactionNumber);
  if (!requested) return temporaryTransactionNumber;

  const context = { branchUnitId, companyId, moduleCode };
  const sequence = await findTransactionNumberForCompanyBranch(tx, context, core);
  if (sequence?.inputMode !== TransactionNumberInputMode.MANUAL) return temporaryTransactionNumber;

  const { scope } = await resolveTransactionNumberSequenceScope(tx, context, sequence, core);
  if (isIssued && (await isIssued(requested, { ...context, scope }))) {
    throw new BadRequestException(`Transaction number ${requested} has already been issued for ${moduleCode}.`);
  }
  return requested;
}

export async function generateTemporaryTransactionNumberForCompanyBranch(
  tx: TransactionNumberWriteClient,
  { branchUnitId, companyId, isUsed, moduleCode }: GenerateTemporaryTransactionNumberOptions,
  core?: TransactionNumberReferences,
) {
  await lockNumberSequence(tx, companyId, moduleCode);
  const sequence = await resolveTransactionNumberSequenceForCompanyBranch(
    tx,
    {
      branchUnitId,
      companyId,
      createDefaultIfMissing: true,
      moduleCode,
    },
    core,
  );
  const sequenceScope = await resolveTransactionNumberSequenceScope(tx, { branchUnitId, companyId, moduleCode }, sequence, core);
  let temporaryNumber = sequenceScope.sequence.temporaryCurrentNumber;
  let transactionNumber = `${sequence.prefix}TMP-${String(temporaryNumber).padStart(sequence.padding, '0')}${sequence.suffix}`;
  while (isUsed && (await isUsed(transactionNumber, { branchUnitId, companyId, moduleCode, scope: sequenceScope.scope }))) {
    temporaryNumber += 1;
    transactionNumber = `${sequence.prefix}TMP-${String(temporaryNumber).padStart(sequence.padding, '0')}${sequence.suffix}`;
  }

  await tx.transactionNumberSequence.updateMany({
    where: { id: { in: sequenceScope.sequenceIds } },
    data: { temporaryCurrentNumber: temporaryNumber + 1 },
  });

  return transactionNumber;
}

export async function lockNumberSequence(tx: TransactionNumberWriteClient, companyId: number, moduleCode: string) {
  const lockKey = `transaction-number:${companyId}:${moduleCode}`;
  await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(7062::int, hashtext(${lockKey}))`);
}

export async function suggestTemporaryTransactionNumberForCompanyBranch(
  tx: TransactionNumberWriteClient,
  { branchUnitId, companyId, createDefaultIfMissing = false, moduleCode }: TransactionNumberContext & TransactionNumberFallbackOptions,
  core?: TransactionNumberReferences,
) {
  if (createDefaultIfMissing) {
    await lockNumberSequence(tx, companyId, moduleCode);
  }
  const sequence = await resolveTransactionNumberSequenceForCompanyBranch(
    tx,
    {
      branchUnitId,
      companyId,
      createDefaultIfMissing,
      moduleCode,
    },
    core,
  );
  const sequenceScope = await resolveTransactionNumberSequenceScope(tx, { branchUnitId, companyId, moduleCode }, sequence, core);
  const temporaryNumber = sequenceScope.sequence.temporaryCurrentNumber;

  return `${sequence.prefix}TMP-${String(temporaryNumber).padStart(sequence.padding, '0')}${sequence.suffix}`;
}

export async function resolveTransactionNumberSequenceForCompanyBranch(
  tx: TransactionNumberWriteClient,
  { branchUnitId, companyId, createDefaultIfMissing = false, moduleCode }: TransactionNumberContext & TransactionNumberFallbackOptions,
  core?: TransactionNumberReferences,
) {
  const sequence =
    (await findTransactionNumberForCompanyBranch(
      tx,
      {
        branchUnitId,
        companyId,
        moduleCode,
      },
      core,
    )) ??
    (createDefaultIfMissing
      ? await createDefaultAutoTransactionNumbersForCompanyModule(
          tx,
          {
            branchUnitId,
            companyId,
            moduleCode,
          },
          core,
        )
      : null);

  if (!sequence) {
    throw new NotFoundException(`Transaction number setup for ${moduleCode} was not found for this branch.`);
  }

  return sequence;
}

export async function resolveTransactionNumberScopeForCompanyBranch(
  tx: TransactionNumberWriteClient,
  context: TransactionNumberContext,
  core?: TransactionNumberReferences,
) {
  const sequence = await resolveTransactionNumberSequenceForCompanyBranch(tx, context, core);

  return resolveTransactionNumberSequenceScope(tx, context, sequence, core);
}

async function createDefaultAutoTransactionNumbersForCompanyModule(
  tx: TransactionNumberWriteClient,
  { branchUnitId, companyId, moduleCode }: TransactionNumberContext,
  core?: TransactionNumberReferences,
) {
  const module = await referenceReader(tx, core).module(moduleCode);
  if (!module) throw new NotFoundException(`Transaction module ${moduleCode} was not found.`);
  const branchUnits = await referenceReader(tx, core).units(companyId, true);
  if (branchUnits.length === 0) {
    throw new BadRequestException('Select an active branch.');
  }

  const existingCount = await tx.transactionNumberSequence.count({
    where: {
      branchUnitId: { in: (await referenceReader(tx, core).units(companyId, false)).map((unit) => unit.id) },
      moduleId: module.id,
    },
  });

  if (existingCount > 0) {
    return null;
  }

  const data = {
    currentNumber: 1,
    inputMode: TransactionNumberInputMode.AUTO,
    moduleId: module.id,
    padding: 6,
    prefix: moduleCode,
    startingNumber: 1,
    temporaryCurrentNumber: 1,
    status: TransactionNumberStatus.ACTIVE,
    suffix: '',
  };

  await tx.transactionNumberSequence.createMany({
    data: branchUnits.map((branchUnit) => ({
      ...data,
      branchUnitId: branchUnit.id,
    })),
    skipDuplicates: true,
  });

  const sequence = await tx.transactionNumberSequence.findUnique({
    where: {
      moduleId_branchUnitId: {
        branchUnitId,
        moduleId: module.id,
      },
    },
  });
  return sequence ? { ...sequence, module: { code: moduleCode } } : null;
}

async function resolveTransactionNumberSequenceScope(
  tx: TransactionNumberWriteClient,
  context: TransactionNumberContext,
  sequence: TransactionNumberSequenceWithModule,
  core?: TransactionNumberReferences,
) {
  const reference = referenceReader(tx, core);
  const activeBranchUnits = await reference.units(context.companyId, true);
  let activeSequences: TransactionNumberSequenceWithModule[];
  if (!core) {
    activeSequences = await legacySequenceQueries(tx).findMany({
      where: { branchUnit: { companyId: context.companyId }, module: { code: context.moduleCode, isActive: true }, status: TransactionNumberStatus.ACTIVE },
      include: { module: { select: { code: true } } },
    });
  } else {
    const [allUnits, module] = await Promise.all([core.units(context.companyId, false), core.module(context.moduleCode)]);
    const rows = module
      ? await tx.transactionNumberSequence.findMany({
          where: { branchUnitId: { in: allUnits.map((unit) => unit.id) }, moduleId: module.id, status: TransactionNumberStatus.ACTIVE },
        })
      : [];
    activeSequences = rows.map((row) => ({ ...row, module: { code: context.moduleCode } }));
  }
  const sequenceBranchIds = new Set(activeSequences.map((item) => item.branchUnitId));
  const isSharedScope = activeBranchUnits.length > 0 && activeBranchUnits.every((branch) => sequenceBranchIds.has(branch.id));

  if (!isSharedScope) {
    return {
      scope: 'branch' as const,
      sequence,
      sequenceIds: [sequence.id],
    };
  }

  return {
    scope: 'all' as const,
    sequence: {
      ...sequence,
      currentNumber: Math.max(...activeSequences.map((item) => item.currentNumber), sequence.currentNumber),
      temporaryCurrentNumber: Math.max(...activeSequences.map((item) => item.temporaryCurrentNumber), sequence.temporaryCurrentNumber),
    },
    sequenceIds: activeSequences.map((item) => item.id),
  };
}

async function findNextAvailableTransactionNumber(
  sequence: TransactionNumberSequenceWithModule,
  isIssued: TransactionNumberIssueCheck | undefined,
  issueContext: TransactionNumberIssueContext,
) {
  let runningNumber = sequence.currentNumber;
  let transactionNumber = formatTransactionNumber(sequence, runningNumber);

  while (isIssued && (await isIssued(transactionNumber, issueContext))) {
    runningNumber += 1;
    transactionNumber = formatTransactionNumber(sequence, runningNumber);
  }

  return {
    runningNumber,
    transactionNumber,
  };
}

async function ensureBranchBelongsToCompany(
  tx: TransactionNumberWriteClient,
  { branchUnitId, companyId }: TransactionNumberContext,
  core?: TransactionNumberReferences,
) {
  const branch = await referenceReader(tx, core).branch(companyId, branchUnitId);

  if (!branch) {
    throw new BadRequestException('Select an active branch.');
  }
}

/** Guarded legacy scripts retain their same-client reference reads during transition.
 * Domain callers MUST supply Core-owned references; Books has no such delegates.
 */
export function referenceReader(tx: TransactionNumberWriteClient, core?: TransactionNumberReferences): TransactionNumberReferences {
  if (core) return core;
  if (!('companyUnit' in tx) || !('module' in tx)) throw new Error('Core-owned numbering references are required for Books persistence.');
  // Narrow scalar read contracts only; never reinterpret a whole Prisma client.
  const units = tx.companyUnit as {
    findFirst(args: {
      where: { companyId: number; id: number; isActive: true; type: { in: typeof TransactionNumberBranchUnitTypes } };
      select: { id: true };
    }): PromiseLike<{ id: number } | null>;
    findMany(args: {
      where: { companyId: number; isActive?: true; type?: { in: typeof TransactionNumberBranchUnitTypes } };
      select: { id: true };
      orderBy?: Array<{ type: 'asc' } | { name: 'asc' } | { id: 'asc' }>;
    }): PromiseLike<Array<{ id: number }>>;
  };
  const modules = tx.module as {
    findFirst(args: { where: { code: string; isActive: true }; select: { id: true } }): PromiseLike<{ id: number } | null>;
  };
  return {
    module: (code) => modules.findFirst({ where: { code, isActive: true }, select: { id: true } }),
    units: (companyId, activeOnly) =>
      units.findMany({
        where: { companyId, ...(activeOnly ? { isActive: true, type: { in: TransactionNumberBranchUnitTypes } } : {}) },
        select: { id: true },
        ...(activeOnly ? { orderBy: [{ type: 'asc' }, { name: 'asc' }, { id: 'asc' }] } : {}),
      }),
    branch: (companyId, id) =>
      units.findFirst({ where: { companyId, id, isActive: true, type: { in: TransactionNumberBranchUnitTypes } }, select: { id: true } }),
  };
}

/** Compatibility query surface for existing guarded legacy scripts; never used by a Books-only client. */
function legacySequenceQueries(tx: TransactionNumberWriteClient) {
  if (!('companyUnit' in tx)) throw new Error('Core references are required for an independent Books client.');
  type LegacyWhere = {
    branchUnitId?: number;
    branchUnit?: { companyId: number };
    module: { code: string; isActive: true };
    status?: typeof TransactionNumberStatus.ACTIVE;
  };
  type LegacyArgs = { where: LegacyWhere; include: { module: { select: { code: true } } } };
  return tx.transactionNumberSequence as unknown as {
    findFirst(args: LegacyArgs): PromiseLike<TransactionNumberSequenceWithModule | null>;
    findMany(args: LegacyArgs): PromiseLike<TransactionNumberSequenceWithModule[]>;
  };
}
